# 🛡️ Wookie Mission Guard

**Save 2,000 mission credits for the next book. Spend the rest with confidence.**

*Version 1.0.2 · Tampermonkey · TornPDA · W00kie Command Deck*

A book finally appears in the [Mission Shop](https://www.torn.com/page.php?sid=missions). Did yesterday’s ammo deal leave you enough credits to buy it?

**Mission Shop Reserve** keeps track for you. It shows how much you can spend and disables purchases that would dip into your book fund. You still choose every reward and confirm every purchase in Torn.

> **No API key required for protection.** Add a key only if you want market estimates or your special ammo counts.

## 💠 How the reserve works

With **2,350 credits**, you have **350 spendable**. A 350-credit mod fits your budget. A 351-credit mod stays locked. An affordable book can use your entire balance.

| Balance | Offer | What happens |
|---:|---|---|
| 1,894 | Grenades for 5 | Locked. Earn 111 more credits to buy them and keep 2,000. |
| 1,894 | Book for 1,860 | Allowed. You’ll have 34 credits left. |
| 2,000 | Item for 1 | Locked. Every credit is reserved. |
| 2,350 | Mod for 350 | Allowed. Exactly 2,000 remain. |

After you buy a book, the reserve rebuilds automatically as you earn credits. You can still buy another affordable book while rebuilding. The temporary weapon named **Book** gets no exception.

The guard checks both **Buy** and **Yes**. If the balance or price is missing or inconsistent, recognized purchase controls stay locked until the shop supplies reliable figures.

## 🔍 Compare rewards at a glance

Open **Reward details** above Available Rewards or tap a reward image. Each offer shows what you’d have left or how many more credits you need.

- **Market value** includes the full bundle. A five-item pack worth $6,500 per item has an estimated value of $32,500. At five credits, that’s $6,500 per credit. Actual sale prices, fees and equipment quality can change the return.
- **Special ammo** matches caliber and ammo type. You can see how many incendiary rounds you own without counting standard rounds. A question mark means the count is unavailable.
- **Weapon mods** get separate price ranges for normal (**N**) and special (**S**) offers. These come from offers seen on this device. One observation shows a single price. As you see more offers, the range expands.
- **Card labels** put the key figures directly on the rewards. Hide them in Settings if you prefer a cleaner shop. Protection stays on.

## ⚙️ Getting started

1. **Tampermonkey** users can open the raw Mission Guard userscript from this repository and confirm installation. **TornPDA** users can paste the complete script into a new userscript entry and enable it. Install one copy.
2. Open [Missions](https://www.torn.com/page.php?sid=missions). Look for **Mission Shop Reserve** above **Available Rewards**. Compare **Balance** with Torn’s total and check **Spendable** before shopping.
3. Choose **Settings** to customize the display. If you use **W00kie Command Deck**, version 1.0.1 adds the **Missions** tab. Update your existing Deck entry to keep your setup.

**Refresh** rechecks the shop. Optional API reads have a 30-second cooldown per selection. **Reset mod ranges** clears the history on this device. If learning is enabled, the current offers immediately start a new history.

## 🔑 Optional API access

Open **Settings → Optional Torn API**. Use [Torn’s key builder](https://www.torn.com/api.html#builder) to create your own 16-character key. Choose **Test** to check permissions, then **Save key** or **Save for session** to apply it.

- **Public** access covers market estimates through `torn.items`.
- **Minimal** access also covers owned ammunition through `user.ammo`.
- **Custom** access lets you grant only the selections you want. Permission checks use `key.info`.

**Privacy and storage.** The script sends your key only to Torn’s API. Supported desktop managers can retain it until cleared. On TornPDA, the key stays in memory for the current page session. **Clear key** removes the credential from the script and discards private ammo counts.

Public prices are cached for six hours. Ammo counts stay in memory with a five-minute freshness window. Preferences and observed mod ranges stay on your device. TornPDA native storage takes priority when available. Other open Missions tabs on the same site can exchange purchase and request signals without sharing keys, balances or inventory.

## 🪲 Troubleshooting

- **Purchase pending** means the guard is waiting for Torn’s balance to update. If the purchase failed or the message persists, reload Missions and verify your balance before trying again.
- **Missing panel or unrecognized controls** means you should check the purchase manually. This is a local safeguard. It cannot enforce a reserve on another device or guarantee protection after a Torn layout change.
- **Missing prices or ammo** can indicate limited key permissions. Test your key in Settings. The reserve keeps working while the API is unavailable.

To report a problem, open **Settings → 🪲** and select **📋 Copy Logs to Clipboard**. Include the script version, device, expected result and what happened. Review the logs before sharing and keep your key private.

## 💠 About Wookie Mission Guard

Shop scanning and purchase protection run only on Missions. The script matches both Torn hosts so the lightweight `window.ThaWookieMissionRewards` interface can support navigation from other Torn pages.

Reward information was inspired by [SakaLuX Mission Rewards](https://greasyfork.org/en/scripts/592711-sakalux-mission-rewards) and independently implemented for Wookie Mission Guard.

**Built by [ShavedW00kie](https://github.com/ShavedW00kie/) · [ThaWookie [2954173]](https://www.torn.com/profiles.php?XID=2954173) · BSD-3-Clause**

If the guard saved your book fund, you can [open Items to send a Xanax tip](https://www.torn.com/item.php). Choose **Send** and enter **ThaWookie [2954173]**. The link opens your inventory. You decide whether to send anything.
