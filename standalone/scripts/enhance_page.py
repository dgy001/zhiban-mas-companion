import sys
from PIL import Image, ImageOps, ImageEnhance, ImageFilter
# A second readable rendering, never replacing the original document.
with Image.open(sys.argv[1]) as source:
    image = ImageOps.exif_transpose(source).convert('RGB')
    image = ImageOps.autocontrast(image, cutoff=0.25)
    image = ImageEnhance.Contrast(image).enhance(1.1)
    image = image.filter(ImageFilter.UnsharpMask(radius=1.2, percent=115, threshold=3))
    image.save(sys.argv[2], quality=95)
