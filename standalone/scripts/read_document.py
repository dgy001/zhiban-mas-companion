import sys, json, pathlib, zipfile, xml.etree.ElementTree as ET
from pypdf import PdfReader
import pypdfium2 as pdfium
from PIL import Image, ImageOps

source = pathlib.Path(sys.argv[1])
kind = sys.argv[2]
output = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else None
pages, images = [], []
suffix = source.suffix.lower()
if suffix == '.pdf':
    reader = PdfReader(source)
    limit = 100 if kind == 'knowledge' else 600
    if len(reader.pages) > limit:
        raise ValueError(f'单份 PDF 超过 {limit} 页，请分成较小的文件上传，已有材料会保留')
    for index, page in enumerate(reader.pages):
        pages.append({'page': index + 1, 'text': page.extract_text() or ''})
    if kind == 'patient' and output:
        output.mkdir(exist_ok=True, parents=True)
        doc = pdfium.PdfDocument(str(source))
        for index in range(len(doc)):
            img = doc[index].render(scale=1.6).to_pil().convert('RGB')
            img.thumbnail((1800, 2400))
            dest = output / f'page-{index+1}.jpg'; img.save(dest, quality=86)
            images.append({'page': index+1, 'path': str(dest)})
    elif not any(p['text'].strip() for p in pages):
        raise ValueError('这份固定资料是扫描件，尚无可读取文字；请上传可复制文字的 PDF 或文本版')
elif suffix == '.docx':
    with zipfile.ZipFile(source) as z:
        info=z.getinfo('word/document.xml')
        if info.file_size > 10_000_000: raise ValueError('文档内容过大')
        root=ET.fromstring(z.read(info))
        ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
        text='\n'.join(''.join(p.itertext()) for p in root.findall('.//w:p',ns))
        pages=[{'page':1,'text':text}]
elif suffix in ['.png','.jpg','.jpeg','.webp']:
    if not output: raise ValueError('图片需要输出目录')
    output.mkdir(exist_ok=True, parents=True)
    with Image.open(source) as original:
        img=ImageOps.exif_transpose(original).convert('RGB'); img.thumbnail((2200,3000))
        dest=output/'image.jpg'; img.save(dest,quality=90)
        images=[{'page':1,'path':str(dest)}]
else:
    raw=source.read_bytes()
    try: text=raw.decode('utf-8-sig')
    except UnicodeDecodeError: text=raw.decode('gb18030')
    pages=[{'page':1,'text':text}]
print(json.dumps({'pages':pages,'images':images},ensure_ascii=False))
