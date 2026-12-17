# Page Request app: build it (flow 10)

A small canvas app where site owners and authors ask for a new page on a
governed site. The app saves a **Page Requests** item, then runs **flow 10**,
which creates a draft page from a brand centre template **with the
requester's own SharePoint rights** and answers the app with the result.
About 30 minutes to build. Build it in the same environment as the
governance solution, then add it to the solution.

## What the requester sees

1. **New page**: page title, site URL, template, purpose, content owner and
   review interval. **Create page** saves the request and runs flow 10.
2. A message: *Draft created* (the draft opens in a new tab), a reason it was
   not created (for example, the site isn't registered or they can't add
   pages there), or *not switched on yet*.
3. **My requests**: their own requests (item-level security), with status,
   page link and error. **Create page** on a request that is still
   *Submitted* runs flow 10 again (for example after page creation is
   switched on, or IT Operations has set a failed request back to
   *Submitted*).

## Before you start

- The Page Requests list exists on the governance site with item-level
  security, and the requesters' group can contribute
  ([DEPLOY-AND-TEST.md §2.1](../DEPLOY-AND-TEST.md)).
- Flow 10 is imported and turned on.
- The four templates are in the brand centre
  (`provisioning/New-BrandCentrePageTemplates.ps1 -CheckOnly` says *All four
  templates are ready*).

## 1. Create the app

1. **Solutions** → the governance solution → **New → App → Canvas app**,
   tablet layout, name **Page Request**.
2. **Data → Add data → SharePoint**: the governance site, list **Page
   Requests**.
3. **Power Automate** pane (or *Action → Power Automate*) → **Add flow** →
   **10 - Page creation request**. Power Apps names it without spaces, for
   example `'10-Pagecreationrequest'`; use the name it shows.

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
- **Create page** button:
  - `DisplayMode`: `If(frmRequest.Valid && !varBusy, DisplayMode.Edit, DisplayMode.Disabled)`
  - `OnSelect`: `Set(varBusy, true); SubmitForm(frmRequest)`
- `frmRequest.OnSuccess`:

```
Set(varResult, '10-Pagecreationrequest'.Run(frmRequest.LastSubmit.ID));
Set(varBusy, false);
Notify(
    varResult.message,
    If(varResult.outcome = "Draft created", NotificationType.Success, NotificationType.Warning),
    10000
);
If(!IsBlank(varResult.pageurl), Launch(varResult.pageurl));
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
- **Create page** button in the template, `Visible:
  ThisItem.'Request status'.Value = "Submitted"`, `OnSelect`:

```
Set(varResult, '10-Pagecreationrequest'.Run(ThisItem.ID));
Notify(varResult.message, If(varResult.outcome = "Draft created", NotificationType.Success, NotificationType.Warning), 10000);
If(!IsBlank(varResult.pageurl), Launch(varResult.pageurl));
Refresh('Page Requests')
```

- A **New page** button: `Navigate(scrNewPage)`.

## 4. Connections: who the flow acts as

Flow 10 has two SharePoint connections:

| Connection reference | Runs as | Used for |
|---|---|---|
| SharePoint | Governance flow owner | Reading the request, the Site Register check, claiming and updating the request |
| SharePoint (requester's own, flow 10) | **The person using the app** | Proving the request is theirs, checking their rights on Site Pages, reading the brand centre template, creating the draft page |

The second is marked *run-only user* in the solution. After import, open
flow 10 → **Details → Run only users → Edit** and check: *SharePoint
(requester's own, flow 10)* = **Provided by run-only user**; every other
connection = the flow owner's connection. The first time someone uses the
app, Power Apps asks them to allow it to use SharePoint as them: that is
this connection.

## 5. Share and publish

1. **Save** and **Publish** the app.
2. **Share** it with the requesters' group (the group that contributes to
   Page Requests). Don't give them co-owner.
3. Test with T30–T35 in [DEPLOY-AND-TEST.md](../DEPLOY-AND-TEST.md) using a
   test requester, not your own admin account.

## Advantages and limits

- The requester can only create pages where SharePoint already lets them,
  and the flow owner needs no rights on the target sites.
- Every page starts from the approved brand centre layout, with a named
  content owner and a review date recorded in Page Requests.
- Pages arrive as drafts. The content owner fills them in and publishes them;
  nothing goes live automatically.
- The app doesn't list sites: the requester types the site URL. Requesters
  can't read the Site Register, so the flow checks it for them.
- Power Apps waits for the flow's answer for up to about two minutes. A run
  that takes longer still finishes, and the requester sees the result in My
  requests and in their email.
