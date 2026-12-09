"""Apply a reviewed source-only ZIP with exact base hashes; never execute ZIP content."""
import hashlib, json, re, stat, sys, zipfile
from pathlib import Path, PurePosixPath

def apply(archive, root):
    root = Path(root).resolve()
    digest = lambda b: hashlib.sha256(b).hexdigest()
    with zipfile.ZipFile(archive) as z:
        entries = z.infolist()
        names = [i.filename for i in entries]
        if len(entries)>250 or len(names)!=len(set(names)) or sum(i.file_size for i in entries)>20_000_000:
            raise ValueError("ZIP demasiado grande o duplicado")
        if any(i.is_dir() or stat.S_ISLNK(i.external_attr >> 16) or i.flag_bits & 1 for i in entries):
            raise ValueError("Solo archivos regulares sin cifrado")
        manifest = json.loads(z.read("manifest.json"))
        files = manifest["files"]
        if not isinstance(files, list) or not files:
            raise ValueError("Manifiesto sin archivos")
        expected = {"manifest.json"}
        changes = []
        seen = set()
        for f in files:
            p = f["path"]
            if not isinstance(p,str) or not (p in {"package.json","package-lock.json","electron-builder.json","index.html","vite.config.ts","tsconfig.json","server.ts","build_pc.bat",".env.example","README.md"} or re.fullmatch(r"(?:src|electron|server|tests)/[A-Za-z0-9_./-]+\.(?:tsx?|[cm]?js|css|json)",p)):
                raise ValueError("Ruta no permitida")
            if any(s in ("",".","..") for s in p.split("/")) or p.lower() in seen:
                raise ValueError("Ruta duplicada o insegura")
            seen.add(p.lower())
            dest = root / PurePosixPath(p)
            if dest.resolve() != dest or not dest.is_relative_to(root):
                raise ValueError("Enlace o ruta fuera del proyecto")
            expected.add("files/"+p)
            data = z.read("files/"+p)
            data.decode("utf-8")
            if digest(data)!=f["sha256"]:
                raise ValueError("Hash incorrecto: "+p)
            old = digest(dest.read_bytes()) if dest.is_file() else None
            if old != f["base_sha256"]:
                raise ValueError("Base diferente: "+p)
            changes.append((dest,data))
        if set(names)!=expected:
            raise ValueError("Archivos extra en ZIP")
        for dest,data in changes:
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(data)
        print("Archivos aplicados:",len(changes))

if __name__=="__main__":
    apply(sys.argv[1],sys.argv[2] if len(sys.argv)>2 else ".")
