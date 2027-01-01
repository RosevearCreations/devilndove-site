import json, os, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
os.chdir(Path(__file__).resolve().parent.parent)
server=ThreadingHTTPServer(("127.0.0.1",0),SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
port=server.server_address[1]
from playwright.sync_api import sync_playwright,expect
cat=json.load(open('dovlin/data/mates_24_product_cards.json'))
chars=cat['characters']
def fn(c,k):return f"{c['number']:02d}_{c['id'].replace('-','_')}_{k}.webp"
assets=[{'asset_id':11,'filename':fn(chars[0],'Portrait')},{'asset_id':12,'filename':fn(chars[1],'Portrait')},{'asset_id':13,'filename':fn(chars[0],'Key_Fob')},{'asset_id':14,'filename':fn(chars[0],'Mug')},{'asset_id':15,'filename':fn(chars[2],'Portrait')},{'asset_id':15,'filename':fn(chars[3],'Portrait')}]
dup=[{'asset_id':21,'filename':fn(chars[1],'Portrait')},{'asset_id':22,'filename':fn(chars[0],'Mug')}]
svg='<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><path fill="#fdf6ed" d="M0 0h128v128H0z"/><circle cx="64" cy="64" r="44" fill="#411132"/></svg>'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 for width in [390,1440]:
  p=b.new_page(viewport={'width':width,'height':900})
  p.route('**/fixture',lambda r:r.fulfill(content_type='text/html',body='<meta charset=utf-8><body data-admin-page="dovlin-readiness"><main id="main"></main><script src="/dovlin/assets/mates-24-cards.js"></script></body>'))
  p.route('**/api/admin/dovlin-readiness-744?jewellery=1',lambda r:r.fulfill(json={'ok':True,'projects':[{'project_id':1,'assets':assets+[assets[0]]},{'project_id':2,'assets':dup}]}))
  p.route('**/api/admin/dovlin-readiness-744?project=**',lambda r:r.fulfill(content_type='image/svg+xml',body=svg))
  p.route('**/dovlin/assets/proofs/**',lambda r:r.fulfill(content_type='image/svg+xml',body=svg))
  p.goto(f'http://127.0.0.1:{port}/fixture')
  first=p.locator('#mate-'+chars[0]['id']);second=p.locator('#mate-'+chars[1]['id'])
  expect(p.locator('.dov24-card')).to_have_count(24)
  expect(first.locator('.dov24-art img')).to_have_attribute('src','/api/admin/dovlin-readiness-744?project=1&mate_asset=11')
  expect(first.locator('.dov24-art img')).to_have_class('dov24-cutout')
  expect(first.locator('.dov24-proof .dov24-stage.ready')).to_have_count(2)
  for v in first.locator('.dov24-proof .dov24-stage img:last-child').all():expect(v).to_have_attribute('src','/api/admin/dovlin-readiness-744?project=1&mate_asset=11')
  expect(first).to_contain_text('Artwork conflict · review required')
  expect(second.locator('.dov24-art')).to_contain_text('Portrait conflict · review required')
  expect(second.locator('.dov24-proof')).to_have_count(2)
  assert second.locator('.dov24-art img').count()==0
  for c in chars[2:4]:expect(p.locator('#mate-'+c['id']+' .dov24-art')).to_contain_text('Portrait conflict · review required')
  print(width,'PASS exact identity, duplicate collapse, conflicting portrait/accessory held, 2 matching masked previews')
  p.route('**/dovlin/data/mates_24_product_cards.json',lambda r:r.fulfill(json={**cat,'characters':[chars[0],{**chars[1],'number':chars[0]['number']},*chars[2:]]}))
  p.reload()
  expect(p.locator('.dov24-error')).to_contain_text('Unexpected 24-character catalogue structure')
  expect(p.locator('.dov24-card')).to_have_count(0)
  print(width,'PASS duplicate character number is refused')

 # Separate ring fixture with actual pixel data, a uniform crop and invalid crop index.
 panels=[(32,387,'red'),(420,354,'green'),(775,354,'blue'),(1130,374,'orange')]
 sheet='<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024">'+''.join(f'<rect x="{x}" y="130" width="{w}" height="236" fill="{colour}"/><rect x="{x+10}" y="140" width="30" height="30" fill="white"/>' for x,w,colour in panels)+'</svg>'
 ring=[{'id':f'DD-R00{i+1}','name':f'Fixture ring {i+1}','metal':'Fixture','stone':'None','size':8,**({'index':i} if i<4 else {'original':100+i})} for i in range(8)]
 for width in [390,1440]:
  p=b.new_page(viewport={'width':width,'height':900})
  p.route('**/fixture',lambda r:r.fulfill(content_type='text/html',body='<meta charset=utf-8><body data-admin-page="dovlin-readiness"><main id="main"><section id="privateJewellery"></section></main><script src="/dovlin/assets/mates-24-cards.js"></script></body>'))
  p.route('**/api/admin/dovlin-readiness-744?jewellery=1',lambda r:r.fulfill(json={'ok':True,'projects':[{'project_id':1,'assets':[],'ringSheet':200,'rings':ring}]}))
  p.route('**/api/admin/dovlin-readiness-744?project=**',lambda r:r.fulfill(content_type='image/svg+xml',body=sheet if 'mate_asset=200' in r.request.url else svg))
  p.route('**/dovlin/assets/proofs/**',lambda r:r.fulfill(content_type='image/svg+xml',body=svg))
  p.goto(f'http://127.0.0.1:{port}/fixture')
  expect(p.locator('.ring-card[data-artwork=ready]')).to_have_count(8)
  expect(p.locator('#dovlin-rings [role=status]')).to_have_text('Artwork previews: 8 / 8 ready')
  pixels=p.locator('.ring-card canvas').evaluate_all("xs=>xs.map(c=>Array.from(c.getContext('2d').getImageData(196,120,1,1).data))")
  assert pixels==[[255,0,0,255],[0,128,0,255],[0,0,255,255],[255,165,0,255]],pixels
  p.route('**/api/admin/dovlin-readiness-744?jewellery=1',lambda r:r.fulfill(json={'ok':True,'projects':[{'project_id':1,'assets':[],'ringSheet':200,'rings':[ring[0],{**ring[1],'index':99},*ring[2:]]}]}))
  bad=sheet.replace('<rect x="785" y="140" width="30" height="30" fill="white"/>','')
  p.route('**/api/admin/dovlin-readiness-744?project=**',lambda r:r.fulfill(content_type='image/svg+xml',body=bad if 'mate_asset=200' in r.request.url else svg))
  p.reload()
  expect(p.locator('.ring-card')).to_have_count(8)
  expect(p.locator('.ring-card[data-artwork=ready]')).to_have_count(6)
  expect(p.locator('.ring-card[data-artwork=unavailable]')).to_have_count(2)
  expect(p.locator('#dovlin-rings [role=status]')).to_have_text('Artwork previews: 6 / 8 ready · 2 unavailable')
  print(width,'PASS eight ring crops/originals, independent blank and invalid crop holds')
  p.close()


server.shutdown()
