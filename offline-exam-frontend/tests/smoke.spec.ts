import{test,expect}from'@playwright/test';test('student login is accessible',async({page})=>{await page.goto('/');await expect(page.getByRole('heading',{name:'Student sign in'})).toBeVisible()});
