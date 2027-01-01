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


server.shutdown()
