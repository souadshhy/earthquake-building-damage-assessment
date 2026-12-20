# QuakeInspect

QuakeInspect is a local desktop research prototype for reviewing visible building damage in paired before-and-after overhead imagery. It detects building groups, offers a four-class damage suggestion, and supports map-based review, notes, and CSV and GeoJSON exports. It supports inspection planning. A prediction cannot establish structural safety or occupancy.

## Team

Sooad Shhadah, Lana Habib, Tala Ramadan, and Musaab Assi (Computer Engineering), and Ahmad Alabdullah (Civil Engineering).

## Windows setup

Use Python 3.12, Node.js 22, and an authorized copy of the QuakeInspect Windows package supplied by the team. The package contains the three model checkpoints. Install the optional demo only when authorized to use its imagery.

From the project folder in PowerShell:

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -m pip install torch==2.7.1 torchvision==0.22.1 --index-url https://download.pytorch.org/whl/cpu
.venv/Scripts/python.exe -m pip install -e .
.venv/Scripts/python.exe scripts/install_assets.py "C:/path/to/QuakeInspect" --demo
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
& ".\Start QuakeInspect.cmd"
```

Omit `--demo` for upload-only operation. Keep the server window open and use http://127.0.0.1:8091. Upload two aligned, three-band, 8-bit RGB GeoTIFFs with the same coordinate system and pixel grid. On CPU, an assessment can take several minutes. Review decisions are stored in the current browser. Export them before moving devices. The server is designed for localhost.

The app uses the Microsoft building detector, a team-trained paired ResNet-18, and a pretrained ChangeOS Swin-T classifier. The Microsoft and EVER notices are in `quake/vendor`. Training and imagery terms apply separately to checkpoints and data.
