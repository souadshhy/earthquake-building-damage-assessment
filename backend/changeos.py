import hashlib
from pathlib import Path

from quake.vendor.ever.ops import ConvUpsampling, LayerNorm2d
from quake.vendor.ever.fpn import FPN, AssymetricDecoder, conv_bn_block
from safetensors.torch import load_file
import torch,torch.nn as nn,torchvision,numpy as np
from rasterio.features import rasterize
from affine import Affine

class Net(nn.Module):
 def __init__(self):
  super().__init__()
  self.encoder=nn.Module()
  self.encoder.swin=torchvision.models.swin_t(weights=None)
  del self.encoder.swin.norm,self.encoder.swin.head
  self.decoder=nn.Module()
  for k in ['loc_neck','dam_neck']:
   setattr(self.decoder,k,nn.Sequential(FPN([96,192,384,768],256,conv_bn_block),AssymetricDecoder(256,256)))
  self.decoder.fuse_conv=nn.Sequential(nn.Conv2d(512,256,1),LayerNorm2d(256),nn.GELU(),nn.Conv2d(256,256,1),LayerNorm2d(256))
  self.head=nn.Module()
  self.head.loc_cls=ConvUpsampling(256,1,4.,1)
  self.head.dam_cls=ConvUpsampling(256,5,4.,1)
 def forward(self,x):
  fs=[]
  for i,block in enumerate(self.encoder.swin.features):
   x=block(x)
   if i%2:fs.append(x.permute(0,3,1,2).contiguous())
  a=self.decoder.loc_neck([f[:1] for f in fs])
  b=self.decoder.dam_neck([f[1:] for f in fs])
  mix=self.decoder.fuse_conv(torch.cat([a,b],1))
  return self.head.dam_cls(mix).softmax(1)[0,1:].numpy(),self.head.loc_cls(a).sigmoid()[0,0].numpy()

DIGEST = "81ae6386ceebe225ab6c072cb987b57312fdcfdb2a7f72ab9b30e5e8f1041cc4"

def load():
    file = Path(__file__).resolve().parents[1] / "runtime/changeos/model.safetensors"
    if hashlib.sha256(file.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("ChangeOS checkpoint verification failed")
    model = Net().eval()
    model.load_state_dict(load_file(str(file)))
    return model

@torch.inference_mode()
def predict(model, before, after, regions):
    if not regions:
        return
    # Rasterize each detected polygon once. Index zero is background.
    labels = rasterize([(r["pixel_geometry"], i+1) for i,r in enumerate(regions)],
                       out_shape=(before.height,before.width),transform=Affine.identity(),dtype="int32")
    sums = np.zeros((len(regions)+1,4))
    for y in range(0,before.height,512):
        for x in range(0,before.width,512):
            ids = labels[y:y+512,x:x+512]
            if not ids.any():
                continue
            batch = torch.stack([torchvision.transforms.functional.to_tensor(
                image.crop((x,y,x+512,y+512))) for image in (before,after)])
            scores,_ = model(torchvision.transforms.functional.normalize(
                batch,[.485,.456,.406],[.229,.224,.225]))
            for i,channel in enumerate(scores):
                sums[:,i] += np.bincount(ids.ravel(),channel[:ids.shape[0],:ids.shape[1]].ravel(),
                                         minlength=len(sums))
    for region,values in zip(regions,sums[1:]):
        if not np.isfinite(values).all() or values.sum() <= 0:
            raise ValueError("Invalid ChangeOS footprint scores")
        region["resnet_probabilities"] = region["native_probabilities"]
        region["native_probabilities"] = (values/values.sum()).tolist()
