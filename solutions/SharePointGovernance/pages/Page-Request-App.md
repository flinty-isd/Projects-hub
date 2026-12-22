# Page Request app: build it (optional, flow 10)

A small canvas app where site owners and authors ask for a new page on a
governed site. **It is optional**: from 1.11.0.0 flow 10 starts by itself
when a **Page Requests** item is saved as *Submitted*, so requesters can just
as well use **New** in the list. The app only gives them a simpler form and
a *My requests* view; it saves the item and doesn't run the flow. Flow 10
picks the request up within 5 minutes, creates a draft page from a brand
centre template (only where the requester can add pages) and emails them.
About 20 minutes to build. Build it in the same environment as the
governance solution, then add it to the solution.

## What the requester sees

1. **New page**: page title, site URL, template, purpose, content owner and
   review interval. **Request page** saves the request.
2. A message: *Request saved. You'll get an email with the draft link within
   a few minutes.*
3. **My requests**: their own requests (item-level security), with status,
   page link and error. **Try again** on a rejected or failed request sets
   it back to *Submitted*, which runs flow 10 again (for example after they
   fix the site URL or get edit rights).

## Before you start

- The Page Requests list exists on the governance site with item-level
  security, and the requesters' group can contribute
  ([DEPLOY-AND-TEST.md §2.1](../DEPLOY-AND-TEST.md)).
- Flow 10 is imported and turned on, and the flow owner is site collection
  admin on the sites that take requests
  ([DEPLOY-AND-TEST.md §2.1c](../DEPLOY-AND-TEST.md)).
- The four templates are in the brand centre
  (`provisioning/New-BrandCentrePageTemplates.ps1 -CheckOnly` says *All four
  templates are ready*).

## 1. Create the app

1. **Solutions** → the governance solution → **New → App → Canvas app**,
   tablet layout, name **Page Request**.
2. **Data → Add data → SharePoint**: the governance site, list **Page
   Requests**.
   You don't add flow 10 to the app.

## 2. New page screen

- Insert an **Edit form** `frmRequest`, data source **Page Requests**,
  `DefaultMode: FormMode.New`.
- Fields, in this order: **Title** (label it *Page title*), **Site URL**,
  **Page template**, **Purpose**, **Content owner**, **Review every
  (months)**. Remove Request status, Page URL, Next review due, Error detail
  and Flow run ID: the flow sets them.
- Under the Site URL field add a label: *The full address of the site, for
  example https://hphneu.sharepoint.com/sites/hpuk-pof-finance-payroll. It
  must be a registered, active site where you can edit pages.*
- **Request page** button:
  - `DisplayMode`: `If(frmRequest.Valid && !varBusy, DisplayMode.Edit, DisplayMode.Disabled)`
  - `OnSelect`: `Set(varBusy, true); SubmitForm(frmRequest)`
- `frmRequest.OnSuccess`:

```
Set(varBusy, false);
Notify("Request saved. You'll get an email with the draft link within a few minutes.", NotificationType.Success, 8000);
ResetForm(frmRequest);
Navigate(scrMyRequests)
```

- `frmRequest.OnFailure`: `Set(varBusy, false); Notify(frmRequest.Error, NotificationType.Error)`

## 3. My requests screen (`scrMyRequests`)

- A vertical gallery `galRequests`, `Items`:
  `SortByColumns('Page Requests', "Created", SortOrder.Descending)`
  (item-level security already limits it to the requester's own items).
- In the template: `ThisItem.Title`, `ThisItem.'Request status'.Value`,
  `ThisItem.'Error detail'`, and a link label with `Text: "Open page"`,
  `Visible: !IsBlank(ThisItem.'Page URL')`,
  `OnSelect: Launch(ThisItem.'Page URL')`.
- **Try again** button in the template, `Visible:
  StartsWith(ThisItem.'Request status'.Value, "Rejected") || ThisItem.'Request status'.Value = "Failed"`, `OnSelect`:

```
Patch('Page Requests', ThisItem, {'Request status': {Value: "Submitted"}});
Notify("Sent again. Check back in a few minutes.", NotificationType.Information, 6000);
Refresh('Page Requests')
```

- A **Refresh** button: `Refresh('Page Requests')`.

- A **New page** button: `Navigate(scrNewPage)`.

## 4. Who the flow acts as

The app uses only the requester's own access to the Page Requests list.
Flow 10 runs separately as the governance flow owner: it reads the requester
from the item's *Created By* (set by SharePoint, so the form can't change
it), looks up their rights on the target site's Site Pages, and creates the
page only if they can add and edit pages there.

## 5. Share and publish

1. **Save** and **Publish** the app.
2. **Share** it with the requesters' group (the group that contributes to
   Page Requests). Don't give them co-owner.
3. Test with T30–T35 in [DEPLOY-AND-TEST.md](../DEPLOY-AND-TEST.md) using a
   test requester, not your own admin account.

## Advantages and limits

- Requesters get pages only where they can already add pages; the flow
  owner does the work, so nobody signs in to a connection.
- Every page starts from the approved brand centre layout, with a named
  content owner and a review date recorded in Page Requests.
- Pages arrive as drafts. The content owner fills them in and publishes them;
  nothing goes live automatically.
- The app doesn't list sites: the requester types the site URL. Requesters
  can't read the Site Register, so the flow checks it for them.
- The result isn't instant: flow 10 checks for new requests every 5
  minutes, so the requester sees the outcome in My requests and in their
  email a few minutes later.
- The flow owner is a site collection administrator on each site that
  takes requests (PERMISSIONS.md §7).
