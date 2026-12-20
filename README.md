<img src="icons/icon128.png" alt="icon" height="100">

# PAYBACK Helper
A Chrome Extension that shows your link for PAYBACK points as well as eCoupons for the website you are currently browsing. Works for PAYBACK.at (Austria).


## Features
- Shows the °P points for the current shop when you visit a PAYBACK partner website
- Shows your eCoupons (activated and not yet activated) for that shop
- Shows your eCoupons for the PAYBACK Prämienshop on praemien.payback.at
- Overlay widget on partner websites with a one-click link to purchase via PAYBACK
- Warns you about unactivated eCoupons before you shop
- Auto-redirects to the PAYBACK affiliate URL when clicking "Über PAYBACK kaufen"
- Displays your °Punkte balance in the popup, split into redeemable and blocked points
- Refresh button to update shops and coupons in the background
- Optional automatic eCoupon activation (popup: "eCoupons automatisch aktivieren" – off, current shop only, or all)
- Data refreshes automatically in the background once it is older than 24 hours


## How To Install (Chrome)

> This is an unpacked (developer) install.

1. Download the repo: **Code → Download ZIP**, then unzip

2. Open Chrome's Extensions page: `chrome://extensions`

3. Turn on **Developer mode** (top-right).

4. Click **Load unpacked** and select the folder that contains `manifest.json`.

5. (Optional) Pin it: click the puzzle-piece **Extensions** icon → **Pin**.

### Update after pulling new changes
Go back to `chrome://extensions` and click **Reload** on the extension card.
The folder must remain, once it is deleted, the extension will not work anymore.

### First Use
After installing, the extension loads your shop list and eCoupons automatically; you can also click **↺ Aktualisieren** in the popup. This briefly opens three background tabs on payback.at (shop list, partner overview, eCoupons) that close themselves once the data is read. You need to be logged in on payback.at for eCoupons to load.


## Images
![Screenshot](images/image1.png)

![Screenshot](images/image2.png)
