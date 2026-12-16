# SmartShop AI guide

SmartShop AI compares the same product on Shopee, Lazada and TikTok Shop by its full cost: price, minus voucher, plus shipping. It recommends the best value and alerts you to price drops.

**It does not fetch prices from the platforms yet.** You add prices by form or CSV. Automatic fetching needs approved API access from each platform.

## Start
1. Double-click `Start SmartShop.cmd`. Your browser opens at http://127.0.0.1:4791.
2. To stop, close the minimised **SmartShop AI** window.

You need Windows and Node.js 24 or later. Nothing else needs installing.

## Search
Select **Search products** at the top right and type a product, size or seller. Select a result, or press Enter for the first one, to go to it. If the product is not saved, use the links to search Shopee, Lazada or BigGo, then select **Add it to compare** and enter the price you found.

## Sign up (demo)
The sign-up page opens first. Choose Google, Microsoft, Facebook or email, then enter a nickname to go to SmartShop AI. Next time, this browser goes straight to the app until you sign out. This is a practice page: it contacts no provider, creates no real account and does not lock the app. It never asks for an email address or password. Your nickname stays in this browser. To sign out, select it at the top right, then select **Sign out**.

## Compare a product
1. Open **Settings** and select **Add prices**.
2. Fill in the form for each platform, or choose a CSV file. Use the same product name and size every time.
3. Select **Preview**, check the result, then select **Save**.
4. Open **Compare**. The best value is at the top.
5. Enter a **Budget** to limit recommendations. Enter a **Target total** to get an alert at that price, including shipping.
6. Select **View on Shopee** (or another platform) to open the listing, or **Buy** when you are ready.

To update a price, add it again with the same name, size and link. The old price stays in the history.

## Today's deals
**Today's deals** shows every saved listing that is on sale or has a voucher, and checks it against your other saved listings of the same product.

| Label | Meaning |
|---|---|
| Real deal | The lowest total, including shipping, among your saved listings without warning signs |
| May be cheaper elsewhere | Another listing has a lower price, but its shipping fee is unknown |
| Cheaper elsewhere | Another listing has a lower total |
| Check carefully | The listing has a warning sign |
| Nothing to compare | No other usable listing is saved |
| Shipping unknown | Add the shipping fee to check this deal |

Suspicious listings and products not confirmed as the same are left out. So are out-of-date prices, so update your prices to keep this page current.

## Smart basket
Use **Basket** to find the cheapest way to buy several products.

1. Tick the products you want and set the quantities. You can also select **Add to basket** on a product or deal.
2. **Cheapest confirmed way to buy** shows which seller to use for each product, and the total with shipping.
3. **Buy everything on one platform** shows the cost of using only Shopee, Lazada or TikTok Shop.

- **Unknown shipping** is never counted as free. The app shows how low the missing fee must be for that option to cost less.
- **Shipping and vouchers** are counted once per product. Sellers may combine shipping or charge more for large quantities, so check the final total on the platform.
- Suspicious and unconfirmed listings are never used. Out-of-date prices, and listings that need checking, are used only if there is nothing better, and are marked.
- The basket is kept in your browser on this PC. Clearing the browser's site data empties it.

## Buy and pay
1. Complete your **Billing information** in **Settings**, then select **Buy** on a listing. Check the item, expected total and when the price was last updated.
2. Choose **FPX (online banking)** or **Touch 'n Go eWallet**.
3. Select **Order and pay**. The listing opens on the platform.
4. Select **Buy Now** there, check the final total and choose your payment method. The platform then sends you to your bank or eWallet. SmartShop AI cannot open the bank page itself, because the payment only exists after the platform creates your order.

**Go to demo bank** opens a practice login, then an approval screen for the bank you choose, or for Touch 'n Go. Next comes a practice platform check, where you approve or reject the payment as Lazada, Shopee or TikTok Shop. None of it is connected to a bank or platform. It is only a demo: no money moves, nothing is ordered and nothing is saved. Log in with your demo ID and password, which are not shown on the screen. **Never type your real bank login there.** To see or change the demo login, open `DEMO_LOGIN` in `app\public\app.js`.

After the platform check is approved, select **View demo invoice**, then **Print or save as PDF** to keep a copy. The invoice is marked as a demo and is not proof of payment. It is not saved in the app, so save the PDF before you close it. For a real purchase, get the invoice from the platform.

The app does not take payments. It never asks for, stores or sends bank, card or eWallet details, and only remembers which method and bank name you last chose.

| Platform | FPX / online banking | Touch 'n Go eWallet |
|---|---|---|
| Shopee | Yes | No |
| Lazada | Yes | Yes |
| TikTok Shop | Not confirmed | Yes |

Checked on 15 December 2026. Platforms can change this, so the checkout page is always right. **Buy** is not offered for suspicious or unconfirmed listings.

## Billing information
Open **Settings** to save your name, address, phone number and email address. They appear under **Billed to** on demo invoices. All four are needed before you can use **Buy**. If any are missing, **Buy** lists them and takes you to the form, then returns you to the item after you save. **Delete** removes them all.

These details are saved in the app's database on this PC, which is not encrypted. They are never sent anywhere and are left out of **Export all prices**, but they are in any copy you make of the `data` folder.

## Ratings and reviews
Each product has a **Ratings and reviews by platform** table for Shopee, Lazada and TikTok Shop. The average counts listings with more reviews more heavily. Only listings confirmed as the same product are included.

If a platform has no rating yet, select **Add rating** in the table, open the listing, then copy its rating and number of reviews. A rating marked **Another seller** is for the same product from a seller not compared here. It is for information only and never affects the score.

To correct a rating, or add one to a particular listing:
1. On the listing, select **View on Shopee** (or another platform) and note its rating and number of reviews.
2. Back in SmartShop AI, open **Add rating and reviews** under that listing.
3. Enter the details and select **Save rating**. You can also paste review comments to have their keywords counted.

A price update never erases a saved rating. The app cannot read ratings from the platforms itself.

## CSV columns
Download the template from **Settings > Add prices**. Money is in RM. Leave unknown details blank.

| Column | Needed? | Notes |
|---|---|---|
| `platform`, `product_name`, `price_myr`, `product_url` | Yes | One exact price, not a range |
| `variant_or_size` | Recommended | Example: `1kg` |
| `shipping_myr`, `voucher_myr` | Recommended | `0` means none. Blank means unknown |
| `checked_at` | Recommended | Example: `2026-12-15 08:00`, Malaysia time |
| `original_price_myr`, `rating`, `review_count`, `seller_name`, `image_url` | Optional | |
| `listing_title` | Optional | Title on the platform. Helps to spot a different size |
| `same_product` | Optional | `yes`, `no` or `unsure` |
| `source_note` | Optional | Where you saw the price |
| `review_highlights` | Optional | What buyers mention. Example: `Packaged well (83); Arrived early (57)` |

## Alert check every 5 minutes
While the app is open, it looks for new alerts every 5 minutes: it imports any CSV files in `data\inbox` and checks for price drops, targets reached, sales and vouchers. New alerts appear on the page within about 30 seconds, and as a Windows pop-up. You are told about each alert once, not every 5 minutes.

It can only find alerts in prices you have added, because it does not fetch prices from the platforms. Change the time in **Settings > Alert rules**, from 1 to 60 minutes, or enter 0 to turn it off.

## Daily check
The check runs once a day from 8:00 AM Malaysia time while the app is open. It imports any CSV files in `data\inbox`, marks old prices and creates alerts. Files with problems move to `data\inbox\needs-fixing`.

To run it when the app is closed, open PowerShell in this folder. Preview the change first:

```powershell
powershell -ExecutionPolicy Bypass -File .\Register-DailyCheck.ps1 -WhatIf
```

Then create the schedule:

```powershell
powershell -ExecutionPolicy Bypass -File .\Register-DailyCheck.ps1
```

You must be signed in to Windows. To remove the schedule, add `-Remove`.

## Windows pop-ups
New alerts also appear as one Windows pop-up per check. Select it to open SmartShop AI, which must be running. Windows shows the sender as **Windows PowerShell**, because the app uses PowerShell to send it.

Use **Settings** to turn pop-ups off or send a test. If nothing appears, check **Windows Settings > System > Notifications** and turn off Do Not Disturb. Missed pop-ups stay in the notification centre (Windows key + N), and every alert stays on the **Alerts** page.

Pop-ups come only while the app is open or when the Windows schedule runs.

## How it decides
- **Score out of 100:** price 50, rating 30, number of reviews 20. Unknown details earn no points.
- **Unknown shipping:** the offer is shown but cannot be recommended. If it could still beat the best value, the app says "may be cheaper" and gives the shipping fee it must stay under. This compares cost only, not ratings.
- **Out of date:** prices older than 2 days, or with no checked date. They create no alerts and are recommended only if there is nothing newer.
- **Price drop alert:** 10% or more below the highest price in 30 days, or since the last drop alert.
- **Sale or voucher alert:** any listing with a price below its listed original price, or with a voucher. You get one alert per promotion, and another if it ends and returns, the voucher grows, or the discount improves by 5 points or more. Fill in `original_price_myr` or `voucher_myr`, because the app cannot see promotions you do not enter. Sellers set the original price, so a big discount is not always a real saving.
- **Warning signs:** a price 25% or more below similar listings, a claimed discount of 70% or more, a low rating, very few reviews, or reviews that mention fake or expired items. One sign means "Check carefully". Two signs, or one strong sign, mean the listing is excluded. This is a warning, not proof of a bad seller.
- **Reviews:** found by English and Malay keywords. No AI model is used, so slang or sarcasm can be missed.

You can change the 10% price drop and 2-day limits in **Settings**.

## Privacy and backup
- Data stays in the `data` folder. There is no account or cloud copy.
- The app accepts connections from this PC only. The database is not encrypted, so use BitLocker if the PC is shared or portable.
- Emails and Malaysian mobile numbers are removed from pasted reviews. Remove names yourself.
- **There is no automatic backup.** Close the app and copy the `data` folder. To restore, close the app and copy it back.
- **Export all prices** in Settings saves price history, but not reviews, alerts, budgets or targets.

## If something goes wrong
| Problem | What to do |
|---|---|
| The page does not load | Run `Start SmartShop.cmd` again |
| The app says the port is used | Set `SMARTSHOP_PORT` to a free number, such as 4800, then start it |
| A row is skipped | Read the reason in the preview, correct the CSV and import it again |
| No recommendation | Read the yellow box. Usually the shipping fee is missing |
| The daily check did not run | See **Settings** and `data\daily-check.log` |

## Test it
- `npm.cmd test` runs the automated tests.
- `npm.cmd run proof` repeats the test run and saves it to `test-output\test-run.md`. It uses a temporary database, not yours.

## Later: automatic prices and Dataverse
- **Official APIs:** apply for each platform's affiliate or partner programme and ask whether Malaysian product prices are included. A connector can then place prices in the same format as the CSV. Not built or tested yet.
- **Dataverse:** all saving and loading is in `app\store.mjs`. Moving needs a Power Platform environment, a suitable licence and an Entra ID app registration limited to the SmartShop tables. Not built or tested yet.
