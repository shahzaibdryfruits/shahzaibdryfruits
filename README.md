# Basheer Gull Dry Fruits POS

This repository contains the complete Zahid Shop POS codebase, including Urdu/English billing, six-column printed receipts, transfers, pending goods, inventory, loans, reports, WhatsApp services, and backups.

The shop name and main color are editable in **Settings → Store Information → Store Name** and **Settings → Main color**. The saved name is shared by the app headers, receipts and browser title. The login screen remembers the last saved name on that browser.

See [shop setup](docs/SHAHZAIB_SETUP.md) before starting. This instance uses the separate `shahzaib-dry-fruits-pos` Firebase project and does not fall back to another shop's database. The older two-shop WhatsApp documents are reference material; use the Shahzaib setup guide for this instance.

Welcome! This guide will help you set up and use the Smart Grocery POS System - a complete solution to manage your grocery store.

---

## What is Smart Grocery POS?

**Smart Grocery POS** is software that helps you run your grocery store more efficiently. Think of it as having a digital helper that:
- ✅ Rings up customer purchases instantly (no more manual calculation)
- ✅ Tracks what products you have in stock
- ✅ Remembers customers who owe you money
- ✅ Keeps sales records automatically
- ✅ Works even when internet is down
- ✅ Works in English and Urdu

Whether you have a small shop or a larger store, this system makes managing your business easier and faster.

---

## Main Features

### 1. **Fast Checkout System** 💳
- Cashiers scan or search for products
- Ring up sales in seconds
- Print receipts instantly
- **Why it matters:** Customers get in and out quickly, less waiting

### 2. **Track Your Stock** 📦
- Know exactly how many items you have
- Get alerts when products are running low
- See when items were added or sold
- **Why it matters:** Never run out of popular items, order at the right time

### 3. **Customer Accounts** 👥
- Keep records of regular customers
- Track who owes you money (loans/credit)
- See their purchase history
- **Why it matters:** Build customer relationships, manage credit easily

### 4. **Staff Management** 👨‍💼
- Create accounts for cashiers and managers
- Different people see different things (safety)
- Track who did what (who rang up which sale)
- **Why it matters:** Control what staff can do, prevent mistakes

### 5. **Receipts & Records** 📄
- Every sale creates a receipt
- Print receipts for customers
- Save receipt copies on the system
- **Why it matters:** Keep records for accounting, customer proof of purchase

### 6. **Works Offline** 🔌
- Still ring up sales if internet goes down
- System catches up when internet returns
- Never lose a sale
- **Why it matters:** Bad internet won't hurt your business

### 7. **Multiple Languages** 🌐
- Use the system in English or Urdu
- Switch instantly with one click
- **Why it matters:** Team works in their preferred language

### 8. **See Your Numbers** 📊
- Daily sales totals
- What items sold the most
- Income reports
- Stock movements
- **Why it matters:** Know if your store is doing well

---

## Who Does What?

### Store Owner / Manager (Admin)
You can do **everything**:
- See all sales and money
- Add or remove products
- Create accounts for staff
- Change store information and printer settings
- View reports and analytics
- View what staff did (audit trail)

### Cashier / Employee
Cashiers can:
- Ring up customer purchases
- Check what's in stock
- Add new customers
- Print receipts
- View today's sales

Cashiers **cannot**:
- Delete products or change prices
- Create new staff accounts
- View other stores' data
- See sensitive reports

**Why this matters:** It's a safety feature. Mistakes are prevented because cashiers can only do their job.

---

## Getting Started - 5 Simple Steps

### Step 1: What You Need
- A computer or laptop
- Internet connection (for setup)
- A printer (optional, but helpful for receipts)

### Step 2: Install the System
1. Contact your administrator to install the software
2. You'll get a login code or password
3. Keep this safe!

### Step 3: First-Time Setup (Admin Only)
1. Log in as admin
2. Go to **Settings**
3. Enter your store name and location
4. If you have a printer, connect it

### Step 4: Create Staff Accounts (Admin Only)
1. Go to **Employees** section
2. Click **Add New Employee**
3. Enter their name and choose their role (Cashier or Manager)
4. Save - they'll get a login password

### Step 5: Add Your Products (Admin Only)
1. Go to **Products** section
2. Click **Add New Product**
3. Enter:
   - Product name (e.g., "Milk 1L")
   - Price
   - Current stock count
   - Product category (optional)
4. Save

**You're ready to start selling!**

---

## Setting Up Firebase (Cloud Storage)

### What is Firebase?
Firebase is like a "safe in the sky" where your store data lives. Think of it as cloud storage - your information is backed up automatically and you can access it from anywhere.

### Do I Need to Do This?
- **If you're starting fresh:** YES, follow the steps below
- **If someone else set this up for you:** Skip to "Using the System"

### Setup Steps (Admin Only)

1. **Get Your Firebase Keys**
   - Visit: https://firebase.google.com
   - Create a free account
   - Use the separate Shahzaib Dry Fruits Firebase project
   - Go to Project Settings
   - Copy your Web App Keys (they look like random text)

2. **Paste Keys into the System**
   - In the folder, find `.env.example`
   - Copy it and name it `.env`
   - Paste your Firebase keys into this file
   - Save the file

3. **Deploy Security Rules**
   - Ask your IT person or follow the setup guide
   - This protects your data - only authorized people can access it

4. **Restart the System**
   - The system will now save all your data to Firebase
   - Data is encrypted and safe

**That's it!** Everything else is automatic.

---

## Using the System - Day-to-Day

### For Cashiers: Ring Up a Sale

1. **Log in** - Enter your username and password
2. **Click "POS Billing"** (Point of Sale)
3. **Find Products:**
   - Type the product name, OR
   - Scan the barcode, OR
   - Scroll through the list
4. **Add to Cart:**
   - Click on the product
   - Enter quantity
   - Click "Add to Cart"
5. **Check Stock:**
   - If item shows red, it's out of stock
   - If it shows yellow, only a few left
6. **Add Customer:**
   - Search for customer name
   - Click to add them to this sale
   - (Optional - you can sell without a customer)
7. **Payment:**
   - Customer pays you
   - Click "Complete Sale"
8. **Receipt:**
   - Click "Print Receipt" to give to customer
   - OR "Email Receipt" if they want it digitally
9. **Done!**
   - Sale is recorded automatically

### Check Stock Levels

1. Click **"Inventory"**
2. See all products and how many you have
3. Items in red = out of stock
4. Items in yellow = running low
5. Click on any item to see details

### Add a New Customer

1. Go to **"Customers"**
2. Click **"Add New Customer"**
3. Enter their name, phone, address
4. Save
5. Next time you sell to them, they'll be in the system

### Check Today's Sales

1. Click **"Dashboard"**
2. See how much money came in today
3. See what sold the most

---

## For Store Owners: Admin Features

### Manage Your Products

**Add a Product:**
1. Go to **Products** → **Add New Product**
2. Enter name, price, quantity
3. Save

**Change a Price:**
1. Go to **Products**
2. Find the product
3. Click "Edit"
4. Change the price
5. Save

**Remove a Product:**
1. Go to **Products**
2. Find the product
3. Click "Delete"
4. Confirm

### Track Inventory Movements

1. Go to **"Inventory"** → **"History"**
2. See when items were added or sold
3. Shows who added them and when
4. Helpful for investigating discrepancies

### Manage Your Staff

**Add New Employee:**
1. Go to **Employees** → **Add New Employee**
2. Enter name and choose role
3. Save - they get a temporary password
4. Tell them their login information

**Remove an Employee:**
1. Go to **Employees**
2. Find the person
3. Click "Deactivate"
4. They can no longer log in

**Change Employee Role:**
1. Go to **Employees**
2. Find the person
3. Click "Edit"
4. Change their role
5. Save

### View What Staff Did

1. Go to **"Reports"** → **"Activity Log"**
2. See who logged in and when
3. See who rang up which sales
4. Helpful for training and verification

### Store Settings

1. Go to **"Settings"**
2. Update store name, location, phone number
3. Connect printer
4. Save

### View Business Reports

1. Click **"Reports"**
2. See daily/weekly sales totals
3. Top selling products
4. Slow-moving items to promote
5. Profit calculations

---

## Managing Inventory

### Why Track Inventory?

Good inventory tracking means:
- Never run out of popular items
- Know when to order new stock
- Know your profit (sales - costs)
- Prevent theft or loss

### When to Update Inventory

**When You Receive New Stock:**
1. Go to **Inventory** → **Add Stock**
2. Find the product
3. Enter quantity received
4. System adds it automatically

**When Items Spoil or Break:**
1. Go to **Inventory** → **Remove Stock**
2. Find the product
3. Enter quantity to remove
4. System records why (damage, expired, etc.)

**System Automatically Updates When:**
- A customer buys something
- You scan items at checkout

### Check What Needs Reordering

1. Go to **Inventory**
2. Look for items in **yellow** (low stock)
3. Check your supplier's prices
4. Order before you run out

---

## Managing Customer Loans & Credit

### What is a Loan?

A "loan" in this system means a customer bought something but will pay later. Examples:
- Customer: "Can you bill me this?"
- Customer: "I'll pay you tomorrow"
- Customer: "Put this on my tab"

### Add a Loan

1. During checkout, after selecting products
2. Click **"Add Customer"**
3. Click **"This is a credit sale"**
4. Customer owes you the money now
5. Receipt shows "CREDIT SALE"

### Track Who Owes Money

1. Go to **"Loans"** section
2. See list of customers and amounts owed
3. See when the money is due
4. Filter by customer name or amount

### Mark a Loan as Paid

1. Go to **"Loans"**
2. Find the customer
3. Click **"Mark as Paid"**
4. Enter payment amount (or full amount)
5. System updates automatically

### View Loan History

1. Go to **"Loans"** → **"History"**
2. See all past loans (paid and unpaid)
3. See payment dates
4. Helpful for recordkeeping

---

## Backing Up Your Data

### Your Data is Automatically Safe

You don't have to do anything! Here's what happens:

- **Every sale is recorded** in the cloud
- **Multiple copies exist** in different locations
- **If your computer breaks**, your data is still safe
- **You can access it** from any computer, any time

### No Manual Backup Needed

Unlike old systems where you saved files, this system:
- Updates automatically
- Syncs to cloud constantly
- You never lose data

**Your data is safer with this system than keeping records on paper or a single computer.**

---

## Troubleshooting - Common Problems & Fixes

### Problem: "I Forgot My Password"

**Fix:**
1. At the login screen, click **"Forgot Password?"**
2. Enter your email
3. Check your email for a reset link
4. Click the link and create a new password
5. Log in with your new password

### Problem: "Internet Went Down, Can I Still Sell?"

**Good news:** YES! The system keeps working offline.
- Ring up sales normally
- Everything works the same
- When internet comes back, it syncs automatically
- No data is lost

### Problem: "I Can't Log In"

**Check:**
1. Is your internet working?
2. Is CAPS LOCK off?
3. Are you using the right username/password?
4. Click "Forgot Password" to reset
5. If still stuck, contact your admin

### Problem: "Printer Isn't Printing Receipts"

**Fix:**
1. Check the printer is turned on
2. Check there's paper in the printer
3. Go to **Settings** → **Printer Settings**
4. Click "Test Print"
5. If it prints, you're good!
6. If not, reconnect the printer

### Problem: "I Can't Find a Product"

**Possible reasons:**
1. Product name might be spelled differently - try searching parts of the name
2. Product might be out of stock - it still shows up, just marked red
3. Ask your manager if product exists in system

**Fix:**
1. Type first few letters of name
2. Click "Browse All" to see everything
3. Ask admin to add it if it doesn't exist

### Problem: "A Sale Rang Up Twice by Mistake"

**Fix:**
1. Go to **Receipts** section
2. Find the duplicate receipt
3. Click on it
4. Click **"Delete Receipt"** or **"Mark as Void"**
5. If customer paid twice, process a refund

### Problem: "Stock Number Is Wrong"

**Example:** System says 50 units, but you only have 30

**Fix:**
1. Go to **Inventory** → **Adjust Stock**
2. Find the product
3. Enter the correct number
4. System updates it
5. (Admin can see why it was changed in the log)

### Problem: "I Can Only See My Own Store's Data"

**This is normal and good!** Security feature means:
- You can only see your store's sales
- You can only see your customers
- Other store employees can't see your data
- This is intentional protection

---

## FAQ - Questions Store Owners Ask

### "Is My Data Safe?"

**Yes!** Your data is:
- Encrypted (scrambled code that only authorized people can read)
- Backed up automatically
- Stored in secure cloud servers
- Protected by passwords and login
- Only people you invite can see it

### "Can Customers See My Prices?"

**No!** Only you and your staff can see:
- Product prices
- Profit margins
- Customer loan amounts
- Inventory levels

Customers only see the total on their receipt.

### "What Happens If the Internet Goes Down?"

**No problem!** The system:
- Keeps working offline
- Saves all sales locally
- Updates the cloud when internet returns
- No data is lost
- No sales are missed

### "Can Multiple People Use It at the Same Time?"

**Yes!** Multiple employees can:
- Be logged in at the same time
- Ring up sales simultaneously
- Use different devices
- All sales sync together

### "Can I Use This on My Phone?"

**Yes!** The system works on:
- Computers and laptops
- Tablets
- Even phones (though small screen is less convenient)
- Any device with a web browser and internet

### "How Much Does It Cost?"

Contact your administrator for pricing information. Many businesses find it saves money through:
- Faster checkout (more sales per hour)
- Better inventory management (less waste)
- Credit tracking (recover money owed)

### "What If I'm Not Technical?"

**Perfect!** This system is designed for non-technical people:
- Simple buttons and words
- Easy to learn (under 30 minutes)
- Help is available
- No coding or tech skills needed

### "Can I Export My Data?"

**Yes!** You can:
- Export sales reports
- Export customer data
- Export inventory lists
- Get data in formats like Excel
- Ask your admin for export options

### "How Do I Train My Staff?"

**Here's what works well:**
1. Show them how to ring up one sale
2. Let them practice with you watching
3. Answer questions as they come up
4. After a few sales, they'll be confident

Most people learn in 30 minutes.

### "What If I Have More Questions?"

**Get Help:**
- Ask your store admin
- Call your system support
- Check the built-in help button (?) in the system

---

## Need Help?

### Quick Support

**Having a problem?** Try these first:
1. Check the **Troubleshooting** section above
2. Ask your store admin
3. Click the **Help (?)** button in the system

### Contact Support

- **Email:** support@grocerypos.com
- **Phone:** +92-XXX-XXXXXXX
- **Hours:** Monday-Friday, 9 AM - 5 PM

### Report a Problem

If you find a bug or issue:
1. Write down what happened
2. What were you trying to do?
3. What went wrong?
4. Contact support with this information

---

## For Developers

If you're a developer setting up this system, see `FIREBASE_SCHEMA.md` for technical details on:
- Database structure
- API endpoints
- Authentication setup
- Deployment instructions

---

## System Requirements

- **Internet:** Broadband connection (works offline too)
- **Browser:** Any modern browser (Chrome, Firefox, Safari, Edge)
- **Computer:** Any modern computer (Windows, Mac, Linux)
- **Printer:** Optional (standard USB printer recommended)
- **Display:** Monitor with 1024x768 minimum resolution

---

## Version & Updates

Current Version: 1.0.0

This system is regularly updated with:
- Bug fixes
- New features
- Security improvements

Your data is always safe during updates.

---

## Thank You!

We're excited you're using Smart Grocery POS. We're here to help your business succeed!

**Questions? Contact support or your administrator.**

**Happy selling! 🛒**

---

*Last Updated: June 2024*
*Smart Grocery POS System - Making Store Management Simple*

## Shared changes across shops

Use `npm run sync:shops` to preview a shared-code edit and `npm run sync:shops -- --apply` to copy it to the other two shops. Shop databases and branding stay separate. See [shared code sync](docs/SHARED_CODE_SYNC.md) for setup, protected files and conflict handling.
