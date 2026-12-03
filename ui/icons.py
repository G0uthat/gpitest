"""Consistent, local monochrome icons using the existing Pillow dependency."""
from PIL import Image, ImageDraw, ImageTk


def icon(index, size=18, color='#e4edf5'):
    """Small, consistent monochrome line icons; no emoji or font dependency."""
    image = Image.new('RGBA', (18, 18))
    d = ImageDraw.Draw(image)
    line = lambda coords: d.line(coords, fill=color, width=2)
    rect = lambda coords: d.rectangle(coords, outline=color, width=1)
    if index == 0:
        line([(2,8),(9,2),(16,8)])
        rect((4,8,14,16))
        rect((8,11,10,16))
    elif index == 1:
        rect((2,4,16,14))
        d.ellipse((6,6,12,12), outline=color)
        line([(3,9),(5,9)])
    elif index == 2:
        d.ellipse((6,2,12,8), outline=color,width=2)
        d.arc((3,8,15,19),180,360,fill=color,width=2)
    elif index == 3:
        d.ellipse((2,2,16,16),outline=color,width=2)
        line([(9,5),(9,9),(12,11)])
    elif index == 4:
        rect((2,4,16,16))
        line([(2,8),(16,8)])
        line([(5,2),(5,6)])
        line([(13,2),(13,6)])
    elif index == 5:
        line([(4,2),(11,2),(15,6),(15,16),(4,16),(4,2)])
        line([(11,2),(11,6),(15,6)])
        line([(7,10),(12,10)])
    elif index == 6:
        line([(3,5),(15,5)])
        line([(9,2),(9,8)])
        line([(3,13),(15,13)])
    elif index == 7:
        d.arc((2,2,16,16),220,540,fill=color,width=2)
        line([(2,3),(2,8),(7,8)])
        line([(9,5),(9,9),(12,9)])
    elif index == 8:
        line([(2,2),(2,16),(16,16)])
        rect((5,10,7,15))
        rect((9,6,11,15))
        rect((13,3,15,15))
    elif index == 9:
        line([(3,5),(15,5)])
        line([(6,3),(12,3)])
        rect((5,6,13,16))
        line([(9,8),(9,14)])
    else:
        d.ellipse((4,4,14,14),outline=color,width=2)
        d.ellipse((7,7,11,11),outline=color)
        for a,b in [((9,1),(9,4)),((9,14),(9,17)),((1,9),(4,9)),((14,9),(17,9))]:
            line([a,b])
    if size != 18:
        image = image.resize((size, size), Image.Resampling.LANCZOS)
    return ImageTk.PhotoImage(image)

