# SmartShop AI

Compares the same product on Shopee, Lazada and TikTok Shop Malaysia by its full cost: price, minus voucher, plus shipping.

**[Try the online demo](https://aliffzulkifli1993.github.io/smartshop-ai/)**. It uses sample prices from December 2026 and needs no installation. Adding prices, automatic alerts and pop-ups need the full app.

To install the demo on a phone, open the link and choose **Add to Home Screen** (Share menu in Safari on iPhone) or **Install app** (Chrome menu on Android).

## Features
- **Compare:** best value by price, rating and reviews, with warnings on suspicious listings
- **Today's deals:** checks whether each sale is really the lowest saved price
- **Smart basket:** the cheapest way to buy several products, on one platform or split
- **Alerts:** price drops, targets reached, sales and vouchers, checked every 5 minutes with Windows pop-ups
- **Demo sign-up, payment and invoice:** practice screens only. No real account, payment or order is made

## Run it
You need Windows and Node.js 24 or later. There is nothing else to install.

1. Double-click `Start SmartShop.cmd`.
2. Open http://127.0.0.1:4791 if your browser does not open by itself.

To load example prices, open **Settings > Add prices** and import a file from `sample-data`. The example prices were read in December 2026 and are out of date.

Run the tests with `npm.cmd test`. After changing the page, rebuild the online demo with `npm.cmd run demo`.

## Limits
- It does not fetch prices. You add them by form or CSV file. Automatic prices need approved API access from each platform.
- Recommendations use fixed rules, not an AI model.
- The app accepts connections from the same PC only. The sign-up page is a demo, not a security lock.
- Saved data stays in the `data` folder, which is left out of this repository.

This project is not connected to Shopee, Lazada, TikTok Shop, Google, Microsoft, Facebook or any bank.

See [GUIDE.md](GUIDE.md) for full instructions.
