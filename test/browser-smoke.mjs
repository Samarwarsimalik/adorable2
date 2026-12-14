import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

export async function browserSmoke({origin,admin,buyer,png}){
  let executablePath=process.env.CHROMIUM_EXECUTABLE;
  let args=[];
  if(process.env.CHROMIUM_ADAPTER){
    const {default: adapter}=await import(process.env.CHROMIUM_ADAPTER);
    executablePath=await adapter.executablePath();
    args=adapter.args.filter(arg=>arg!=='--disable-web-security');
  }
  const browser=await chromium.launch({executablePath,args});
  async function context(cookie,options={}){
    const value=await browser.newContext({viewport:{width:1180,height:920},...options});
    const [name,token]=cookie.split('=');
    await value.addCookies([{name,value:token,url:origin}]);
    return value;
  }
  try{
    const editor=await context(admin);
    const page=await editor.newPage();
    page.setDefaultTimeout(10000);
    const issues=[];page.on('pageerror',err=>issues.push(err.message));
    if(process.env.CAPTURE_HARBOR_HOME){
      await page.goto(origin);
      await page.getByRole('heading',{name:/Make room/}).waitFor();
      await page.screenshot({path:process.env.CAPTURE_HARBOR_HOME});
    }
    await page.goto(origin+'/admin/products/new');
    await page.getByLabel('Title',{exact:true}).fill('Browser oak tray');
    await page.getByLabel('Category',{exact:true}).fill('Tableware');
    const visual=page.getByRole('textbox',{name:'Visual content'});
    await visual.fill('Material and care');
    await page.getByRole('button',{name:'H2',exact:true}).click();
    await page.getByRole('button',{name:'Insert table'}).click();
    await page.getByRole('button',{name:'Image',exact:true}).click();
    await page.getByLabel('Upload JPG, PNG or WebP').setInputFiles({name:'admin-editor-photo.png',mimeType:'image/png',buffer:png});
    await page.getByRole('button',{name:'admin-editor-photo.png'}).waitFor();
    await page.getByRole('button',{name:'Use selected image',exact:true}).click();
    await page.getByLabel('Image alt text',{exact:true}).fill('Oak tray from above');
    await page.getByLabel('Caption',{exact:true}).fill('Natural finish');
    await page.getByRole('button',{name:'HTML',exact:true}).click();
    const source=page.getByLabel('HTML source');
    const html=await source.inputValue();
    for(const element of ['<h2>','<table','<img','Oak tray from above','Natural finish'])assert(html.includes(element),element);
    await source.fill(html+'<h3>Made for daily use</h3><pre><code>&lt;literal&gt;</code></pre>');
    await page.getByRole('button',{name:'Validate and return to Visual'}).click();
    await visual.getByRole('heading',{name:'Made for daily use'}).waitFor();
    await visual.locator('table').waitFor();
    await visual.getByRole('img',{name:'Oak tray from above'}).waitFor();
    await page.getByRole('button',{name:'Add gallery images'}).click();
    await page.getByRole('button',{name:'admin-editor-photo.png'}).click();
    await page.getByRole('button',{name:'Use selected images'}).click();
    await page.getByLabel('Primary image alt text').fill('Oak tray cover');
    await page.getByLabel('SKU',{exact:true}).fill('BROWSER-OAK-001');
    await page.getByLabel('Selling price (₹)',{exact:true}).fill('499');
    await page.getByLabel('Stock',{exact:true}).fill('3');
    await page.getByLabel('Status',{exact:true}).selectOption('active');
    await page.getByRole('button',{name:'Save product',exact:true}).click();
    await page.waitForURL('**/admin/products');
    await page.getByRole('row',{name:/Browser oak tray/}).getByRole('link',{name:'Edit'}).click();
    await visual.getByRole('heading',{name:'Material and care'}).waitFor();
    await visual.locator('table').waitFor();
    await visual.getByRole('img',{name:'Oak tray from above'}).waitFor();
    await page.goto(origin+'/shop/browser-oak-tray');
    await page.getByRole('heading',{name:'Browser oak tray',level:1}).waitFor();
    await page.getByRole('heading',{name:'Material and care',level:2}).waitFor();
    await page.getByRole('table').waitFor();
    await page.getByRole('img',{name:'Oak tray from above'}).waitFor();
    await page.getByText('<literal>',{exact:true}).waitFor();
    assert.deepEqual(issues,[]);
    await editor.close();

    const customer=await context(buyer,{geolocation:{latitude:19.076,longitude:72.8777},permissions:['geolocation'],viewport:{width:430,height:880}});
    await customer.route('https://tile.openstreetmap.org/**',route=>route.fulfill({contentType:'image/png',body:png}));
    const shop=await customer.newPage();shop.setDefaultTimeout(10000);
    await shop.goto(origin+'/shop/browser-oak-tray');
    await shop.getByRole('button',{name:'Add to bag'}).click();
    await shop.getByText('Added to bag.').waitFor();
    await shop.getByRole('link',{name:/Bag 1/}).click();
    await shop.getByRole('link',{name:'Continue to checkout'}).click();
    await shop.getByRole('button',{name:'Use my current location'}).click();
    await shop.getByRole('button',{name:'Confirm delivery pin'}).click();
    await shop.getByText('Pin confirmed. Check the delivery address below.').waitFor();
    assert.equal(await shop.getByLabel('Postcode',{exact:true}).inputValue(),'400001');
    await shop.getByLabel('Recipient name').fill('Browser buyer');
    await shop.getByLabel('Contact number (+ country code)').fill('+919999999999');
    await shop.getByRole('button',{name:'Review final total'}).click();
    await shop.getByRole('radio',{name:'Cash on delivery'}).check();
    await shop.getByRole('button',{name:'Send phone code'}).click();
    const demo=await shop.getByText(/Development code: \d+/).textContent();
    await shop.getByLabel('Phone verification code').fill(demo.match(/\d{6}/)[0]);
    await shop.getByRole('button',{name:'Confirm COD order'}).click();
    await shop.waitForURL('**/account/orders/*');
    await shop.getByText('confirmed',{exact:true}).first().waitFor();
    await shop.getByRole('link',{name:'View confirmed delivery pin'}).waitFor();
    await customer.close();

    const denied=await context(buyer);
    await denied.addInitScript(()=>{Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_ok,error){error({code:1});}}});});
    const manual=await denied.newPage();
    await manual.goto(origin+'/shop/browser-oak-tray');
    await manual.getByRole('button',{name:'Add to bag'}).click();
    await manual.getByRole('link',{name:/Bag 1/}).click();
    await manual.getByRole('link',{name:'Continue to checkout'}).click();
    await manual.getByRole('button',{name:'Use my current location'}).click();
    await manual.getByText('Location permission denied. Enter your address below.').waitFor();
    for(const [name,value] of [['Recipient name','Manual buyer'],['Contact number (+ country code)','+919999999999'],
      ['Flat or house number','17'],['Street','Manual Street'],['Postcode','400001'],['City','Mumbai'],['State','Maharashtra']]){
      await manual.getByLabel(name,{exact:true}).fill(value);
    }
    await manual.getByRole('button',{name:'Review final total'}).click();
    await manual.getByRole('button',{name:'Open secure payment'}).waitFor();
    console.log('PASS: real UI editor/media/HTML round trip, published page, cart, allowed and denied geolocation, manual quote, COD OTP and saved pin');
  }finally{await browser.close();}
}
