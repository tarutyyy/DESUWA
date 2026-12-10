import numpy as np, cv2
from PIL import Image
a=np.array(Image.open('reference/reference.png').convert('RGB')).astype(int)
im=Image.open('output/preview.png').convert('RGBA'); bg=Image.new('RGBA',im.size,(255,255,255,255)); bg.alpha_composite(im)
b=np.array(bg.convert('RGB')).astype(int)
d=np.abs(a-b).sum(2); heat=cv2.applyColorMap(np.clip(d*2,0,255).astype(np.uint8),cv2.COLORMAP_INFERNO)[:,:,::-1]
Image.fromarray(heat).save('output/difference.png')
Image.fromarray(np.hstack([a,b,heat]).astype(np.uint8)).save('output/comparison.png')
