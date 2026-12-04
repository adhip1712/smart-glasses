"""Verified local document and PowerPoint creation for Visionary Nexus."""
from __future__ import annotations

import os
import re
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from task_engine import _allowed_directory, _filename, _write_docx

def _paragraph(text: str, level: int = 0, size: int = 1800, bold: bool = False) -> str:
    safe = escape(str(text)[:1200])
    emphasis = '1' if bold else '0'
    return (
        '<a:p><a:pPr lvl="' + str(min(max(level, 0), 4)) + '"/>'
        '<a:r><a:rPr lang="en-US" sz="' + str(size) + '" b="' + emphasis + '" dirty="0">'
        '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Arial"/></a:rPr>'
        '<a:t xml:space="preserve">' + safe +
        '</a:t></a:r><a:endParaRPr lang="en-US"/></a:p>'
    )

def _slide_xml(title: str, bullets: list[str], index: int) -> str:
    title_shape = (
        '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
        '<p:spPr><a:xfrm><a:off x="650000" y="420000"/><a:ext cx="10900000" cy="1050000"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        '<p:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/>' +
        _paragraph(title, 0, 3200, True) + '</p:txBody></p:sp>'
    )
    body_paragraphs = ''.join(_paragraph('• ' + item, 0) for item in bullets[:8])
    body_shape = (
        '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
        '<p:spPr><a:xfrm><a:off x="850000" y="1750000"/><a:ext cx="10400000" cy="4750000"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        '<p:txBody><a:bodyPr wrap="square" anchor="t"/><a:lstStyle/>' +
        (body_paragraphs or _paragraph('')) + '</p:txBody></p:sp>'
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
        '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="000000"/></a:solidFill></p:bgPr></p:bg>'
        '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/>'
        '<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>'
        '<a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/>'
        '<a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
        title_shape + body_shape +
        '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
    )

def _write_pptx(target: Path, title: str, slides: list[dict]) -> None:
    if not slides:
        slides = [{"title": title, "bullets": []}]
    slides = slides[:30]
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
        '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
        '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
        '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
        + ''.join(f'<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' for i in range(1, len(slides)+1))
        + '</Types>'
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'
        '</Relationships>'
    )
    presentation = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'
        + ''.join(f'<p:sldId id="{255+i}" r:id="rId{i+1}"/>' for i in range(len(slides)))
        + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>'
        '<p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
    )
    pres_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
        + ''.join(f'<Relationship Id="rId{i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>' for i in range(1, len(slides)+1))
        + '</Relationships>'
    )
    master = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
        '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
        '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
        '<p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst>'
        '<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>'
    )
    master_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'
        '</Relationships>'
    )
    layout = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">'
        '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
        '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'
    )
    layout_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>'
        '</Relationships>'
    )
    theme = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Visionary Nexus">'
        '<a:themeElements><a:clrScheme name="Monochrome"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>'
        '<a:dk2><a:srgbClr val="333333"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>'
        + ''.join(f'<a:{name}><a:srgbClr val="{value}"/></a:{name}>' for name, value in [('accent1','777777'),('accent2','999999'),('accent3','BBBBBB'),('accent4','555555'),('accent5','DDDDDD'),('accent6','444444')])
        + '<a:hlink><a:srgbClr val="FFFFFF"/></a:hlink><a:folHlink><a:srgbClr val="CCCCCC"/></a:folHlink></a:clrScheme>'
        '<a:fontScheme name="Arial"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme>'
        '<a:fmtScheme name="Simple"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
        '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst>'
        '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>'
        '</a:themeElements></a:theme>'
    )
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=".vn-pptx-", suffix=".tmp", dir=target.parent)
    os.close(fd)
    try:
        with zipfile.ZipFile(temp_name, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("[Content_Types].xml", content_types)
            archive.writestr("_rels/.rels", root_rels)
            archive.writestr("ppt/presentation.xml", presentation)
            archive.writestr("ppt/_rels/presentation.xml.rels", pres_rels)
            archive.writestr("ppt/slideMasters/slideMaster1.xml", master)
            archive.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", master_rels)
            archive.writestr("ppt/slideLayouts/slideLayout1.xml", layout)
            archive.writestr("ppt/slideLayouts/_rels/slideLayout1.xml.rels", layout_rels)
            archive.writestr("ppt/theme/theme1.xml", theme)
            for index, slide in enumerate(slides, 1):
                archive.writestr(f"ppt/slides/slide{index}.xml", _slide_xml(str(slide.get("title") or f"Slide {index}"), [str(x) for x in (slide.get("bullets") or [])], index))
                archive.writestr(f"ppt/slides/_rels/slide{index}.xml.rels",
                    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
                    '</Relationships>')
        with zipfile.ZipFile(temp_name) as archive:
            bad = archive.testzip()
            if bad:
                raise RuntimeError("The PowerPoint archive failed integrity verification.")
            for index in range(1, len(slides)+1):
                xml = archive.read(f"ppt/slides/slide{index}.xml").decode("utf-8")
                if not xml:
                    raise RuntimeError("A PowerPoint slide could not be read back.")
        os.replace(temp_name, target)
    finally:
        try:
            if os.path.exists(temp_name):
                os.unlink(temp_name)
        except OSError:
            pass

def _safe_artifact_path(filename: str, directory: str | None, suffix: str) -> Path:
    name = str(filename or "").strip()
    if not name:
        raise ValueError("Provide a filename for the artifact.")
    if Path(name).suffix.casefold() != suffix:
        name = Path(name).stem + suffix
    if suffix == ".docx":
        name = _filename(name, "word")
    elif suffix == ".pptx":
        if Path(name).name != name or re.search(r'[<>:"/\\|?*]', name) or len(name) > 120:
            raise ValueError("Use a valid PowerPoint filename without a folder path.")
    folder = _allowed_directory(directory, create=True)
    return folder / name

def create_document(payload: dict) -> dict:
    title = str(payload.get("title") or "Visionary Nexus Document").strip()[:180]
    sections = payload.get("sections") or []
    if not isinstance(sections, list) or len(sections) > 40:
        raise ValueError("A document can contain up to 40 sections.")
    lines = [title, "=" * min(len(title), 80), ""]
    for section in sections:
        if not isinstance(section, dict):
            continue
        heading = str(section.get("heading") or "").strip()[:180]
        body = str(section.get("body") or "").strip()[:8000]
        if heading:
            lines.extend([heading, "-" * min(len(heading), 80)])
        if body:
            lines.extend([body, ""])
    if len("\n".join(lines)) > 100_000:
        raise ValueError("The document is too large. Keep it under 100,000 characters.")
    target = _safe_artifact_path(str(payload.get("filename") or "Visionary-Nexus-Document.docx"), payload.get("directory"), ".docx")
    if target.exists() and payload.get("confirmed_overwrite") is not True:
        return {"success": False, "requires_confirmation": True, "target": str(target), "message": "A document with that name already exists. Confirm overwrite before replacing it."}
    temp = target.with_name("." + target.name + ".tmp")
    try:
        _write_docx(temp, "\n".join(lines))
        with zipfile.ZipFile(temp) as archive:
            xml = archive.read("word/document.xml").decode("utf-8")
            if escape(title) not in xml:
                raise RuntimeError("The Word document did not pass read-back verification.")
        os.replace(temp, target)
    finally:
        if temp.exists():
            temp.unlink()
    try:
        if os.name == "nt" and payload.get("open_after_creation", True) is not False:
            os.startfile(str(target))
    except OSError:
        pass
    return {"success": True, "task": "create_document", "path": str(target), "verified": True, "message": "Created and verified the Word document."}

def create_presentation(payload: dict) -> dict:
    title = str(payload.get("title") or "Visionary Nexus Presentation").strip()[:180]
    slides = payload.get("slides") or []
    if not isinstance(slides, list) or len(slides) > 30:
        raise ValueError("A presentation can contain up to 30 slides.")
    normalized = []
    for slide in slides:
        if not isinstance(slide, dict):
            continue
        heading = str(slide.get("title") or "").strip()[:180]
        bullets = slide.get("bullets") or []
        if not isinstance(bullets, list):
            bullets = [str(bullets)]
        normalized.append({"title": heading or title, "bullets": [str(x)[:500] for x in bullets[:8]]})
    if not normalized:
        normalized = [{"title": title, "bullets": []}]
    target = _safe_artifact_path(str(payload.get("filename") or "Visionary-Nexus-Presentation.pptx"), payload.get("directory"), ".pptx")
    if target.exists() and payload.get("confirmed_overwrite") is not True:
        return {"success": False, "requires_confirmation": True, "target": str(target), "message": "A presentation with that name already exists. Confirm overwrite before replacing it."}
    _write_pptx(target, title, normalized)
    opened = False
    open_error = None
    try:
        if os.name == "nt" and payload.get("open_after_creation", True) is not False:
            os.startfile(str(target))
            opened = True
    except OSError as exc:
        open_error = type(exc).__name__
    return {"success": True, "task": "create_presentation", "path": str(target), "verified": True,
            "slides": len(normalized), "opened_in_app": opened, "open_error": open_error,
            "message": f"Created and verified a {len(normalized)}-slide PowerPoint presentation." + (" Opened it in the default presentation app." if opened else "")}
