import {expect,test} from '@playwright/test';
import { ADMIN_EMAIL, ADMIN_PASSWORD, UI, confirmDisposable, customer, customerPassword, local, login, product } from './setup';
const OPERATOR = local(process.env.OPERATOR_URL ?? 'http://127.0.0.1:4188');

test.beforeAll(confirmDisposable);

test('operator sees fresh SKU stock over real Catalog HTTP',async ({page,request})=>{
  const item=await product(request);
  await login(page,OPERATOR,ADMIN_EMAIL,ADMIN_PASSWORD,'Sign in');
  await expect(page.getByRole('heading',{name:'Orders queue'})).toBeVisible();
  await page.getByLabel('SKU').fill(item.sku);
  const stock=()=>page.waitForResponse(r=>r.url()===OPERATOR+'/api/catalog/products/'+item.id+'/stock');
  const first=stock();
  await page.getByRole('button',{name:'Check stock'}).click();
  expect((await first).status()).toBe(200);
  await expect(page.getByTestId('operator-stock')).toHaveText(item.sku+': 5 available');
  expect((await request.patch(UI+'/api/catalog/products/'+item.id,{headers:item.auth,data:{stock:2}})).status()).toBe(200);
  const second=stock();
  await page.getByRole('button',{name:'Check stock'}).click();
  expect((await (await second).json()).stock).toBe(2);
  await expect(page.getByTestId('operator-stock')).toHaveText(item.sku+': 2 available');
});

test('customer sign-in leaves the operator desk unavailable',async ({page,request})=>{
  const email=await customer(request);
  await login(page,OPERATOR,email,customerPassword,'Sign in');
  await expect(page.getByRole('status')).toHaveText('An operator account is required.');
  await expect(page.getByRole('heading',{name:'Orders queue'})).toBeHidden();
});

test('selecting a queue status shows the processed fixture order from real Orders HTTP',async ({page,request})=>{
  const email=await customer(request);
  const item=await product(request);
  const auth=await request.post(UI+'/api/users/auth/login',{data:{email,password:customerPassword}});
  expect(auth.status()).toBe(200);
  const headers={authorization:'Bearer '+(await auth.json()).token};
  const created=await request.post(UI+'/api/orders/orders',{headers,data:{items:[{productId:item.id,quantity:1}]}});
  expect(created.status()).toBe(201);
  const id=(await created.json()).id;
  await expect.poll(async()=> (await (await request.get(UI+'/api/orders/orders/'+id,{headers})).json()).status).toBe('PROCESSED');
  await login(page,OPERATOR,ADMIN_EMAIL,ADMIN_PASSWORD,'Sign in');
  await expect(page.getByRole('heading',{name:'Orders queue'})).toBeVisible();
  const filtered=page.waitForResponse(r=>r.url().includes(OPERATOR+'/api/orders/orders?status=PROCESSED'));
  await page.getByLabel('Status').selectOption('PROCESSED');
  const res=await filtered;
  expect(res.status()).toBe(200);
  const result=await res.json();
  expect(result.items.some((entry:{id:string})=>entry.id===id)).toBe(true);
  expect(result.items.every((entry:{status:string})=>entry.status==='PROCESSED')).toBe(true);
  await expect(page.getByRole('list',{name:'Orders'}).getByRole('listitem')).toHaveCount(result.items.length);
  await expect(page.locator('[data-order-id="'+id+'"]')).toContainText('PROCESSED');
});
