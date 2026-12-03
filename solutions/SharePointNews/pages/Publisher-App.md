# Publisher app: build guide

A Power Apps canvas app where publishers write a news post in a form and
send it. Flow **C4** then creates the post on HPUK News or Other News in the
**HPUK News post** template layout, with Internal Communications as the
author byline, sets its page details and either
publishes it or leaves a draft for the publisher to check (see *How it
behaves*). The existing flows then take over: C1 expiry and archive, C2
Monday roundup, C3 urgent alerts.

```
Publisher app ──► News Post Requests (HPUK News) ──► C4 ──► news post on HPUK News / Other News
                                                     │
                                                     └─► email to the publisher with the link
```

Who builds it: a member of the news configuration maintainers group, signed
in with an account that has a Power Apps licence (Microsoft 365 is enough:
SharePoint is a standard connector). Time: about 45 minutes.

## How it behaves

| Request | `AppAutoPublish` = No (default) | `AppAutoPublish` = Yes |
|---|---|---|
| Not urgent | Draft created; the publisher checks it, adds a banner image and selects **Post news** | Published straight away |
| Urgent | Draft created; an **urgent publisher** (Chloe, Rachel or Toby) publishes it, and C3 sends the alert | Same: urgent posts are never published by the flow |
| Requester not in the target site's publisher group | Rejected, nothing created, the requester is told | Same |

Why urgent posts stay drafts: C3 sends an urgent alert only when the person
who **published** the page is an urgent publisher. If C4 published it, the
publisher would be the flow's account and the alert would be skipped.

What the form can't do: pictures, video, formatting, Strategy theme and
audience targeting are added on the page before publishing. The form takes
plain text; each new line becomes a paragraph, and anything that looks like
HTML is shown as text.

## 1. Before you start

- The **News Post Requests** list exists on HPUK News
  (`Provision-NewsSites.ps1` creates it with its permissions; by hand, use the
  columns in `sharepoint/list-schema.json`). Department and Category must be
  **managed metadata** columns on the same term sets as Site Pages.
- News solution **1.9.0.0** is imported, with these environment variables
  set: `HPUKPublisherGroupId` and `OtherPublisherGroupId` (the publisher
  groups' Entra object IDs) and `AppAutoPublish` (leave **No** to start).
  C4 is on, and its Office 365 Groups connection is signed in as the named
  news flow owner.

## 2. Create the app from the list

1. make.powerapps.com → **+ Create** → **Start with data** (or *Start from
   SharePoint*) → **SharePoint** → connect → the HPUK News site → **News Post
   Requests** → **Create app**.
2. Power Apps builds three screens: **BrowseScreen1** (list), **DetailScreen1**
   (one request) and **EditScreen1** (the form). Keep their names: the
   formulas below use them.
3. **File → Settings**: name **HPUK News Publisher**, description *Write and
   send a news post*. Save.

## 3. Browse screen: my requests

| Control | Property | Formula |
|---|---|---|
| BrowseScreen1 | OnVisible | `Refresh('News Post Requests')` |
| BrowseGallery1 | Items | `SortByColumns(Filter('News Post Requests', StartsWith(Title, TextSearchBox1.Text)), "Created", SortOrder.Descending)` |
| Title in the gallery (first label) | Text | `ThisItem.Title` |
| Second label | Text | `ThisItem.'Publish on'.Value & " · " & Text(ThisItem.Created, "d mmm yyyy, hh:mm")` |
| Third label (rename **lblStatus**) | Text | `ThisItem.'Request status'.Value` |
| lblStatus | Color | `Switch(ThisItem.'Request status'.Value, "Published", ColorValue("#107C10"), "Draft created", ColorValue("#005E86"), "Submitted", ColorValue("#8A5A00"), ColorValue("#C4314B"))` |
| Title bar (LblAppName1) | Text | `"My news posts"` |
| Header rectangle (RectQuickActionBar1) | Fill | `ColorValue("#002E6D")` |

Each publisher sees only their own requests: the list's item-level security
does that, so no filter on *Created By* is needed.

## 4. The form (EditScreen1)

1. Select **EditForm1** → **Edit fields**. Remove *Request status*, *Page
   URL*, *Error detail* and *Flow run ID*. Order the rest:
   Publish on, Title, Summary, Main content, Action required, Action deadline,
   Attachment links, Contact name, Contact details, Department, Category,
   Port, Expiry date, Include in weekly roundup, Urgent.
2. Rename *Title*'s label: select its card → **Advanced** → unlock →
   DisplayName `"Headline"`.
3. For **Summary**, **Main content**, **Action required** and **Attachment
   links**: select the text box in the card → **Mode** `TextMode.MultiLine`,
   **Height** `160` (Main content `320`).
4. Help text. Add a label under these cards (unlock the card first):

   | Card | Label text |
   |---|---|
   | Summary | `"One or two sentences: who is affected and what they need to know. It shows in emails, Teams and the news lists."` |
   | Main content | `"Plain text. Each new line is a new paragraph. Add pictures and video on the page before you publish."` |
   | Attachment links | `"Upload files to Notices and Attachments first, then paste each link on its own line."` |
   | Urgent | `"Urgent posts are created as a draft. An urgent publisher (Chloe, Rachel or Toby) publishes it, and that sends the alert."` |
   | Port | `"Choose the ports affected, or All ports."` |

5. Properties:

   | Control | Property | Formula |
   |---|---|---|
   | EditForm1 | OnSuccess | `Notify("Sent. You'll get an email with a link to your post in a few minutes.", NotificationType.Success); Back()` |
   | EditForm1 | OnFailure | `Notify("Not sent: " & EditForm1.Error, NotificationType.Error)` |
   | Tick icon (IconAccept1) | OnSelect | `SubmitForm(EditForm1)` |
   | LblFormTitle (title bar) | Text | `"New news post"` |
   | Header rectangle | Fill | `ColorValue("#002E6D")` |

## 5. Detail screen: what happened

1. **Hide the edit icon** (IconEdit1 → Visible `false`). Changing a request
   after it's sent doesn't change the post: the publisher edits the page in
   SharePoint instead.
2. Add a button **Open the post**:
   Text `"Open the post"`, Visible `!IsBlank(DetailForm1.Item.'Page URL')`,
   OnSelect `Launch(DetailForm1.Item.'Page URL')`.
3. Add a label under the form, Text:
   `Switch(DetailForm1.Item.'Request status'.Value,
   "Submitted", "Waiting for the flow (usually under 5 minutes).",
   "Draft created", "Open the post, check it, add a banner image with alt text, then select Post news.",
   "Published", "Live in the news.",
   "Rejected - not a publisher", "Only members of the site's publisher group can publish there. Ask Communications.",
   "Failed: Communications support has been told. Error: " & DetailForm1.Item.'Error detail')`

## 6. Publish and share

1. **Save** → **Publish** → *Publish this version*.
2. **Share** the app with the **HPUK News publishers** and **Other News
   publishers** groups (*User*, not *Co-owner*). They already have access to
   the list through its permissions.
3. Add the app to the **SharePoint News and Notices** solution (*Solutions →
   the solution → Add existing → App → Canvas app*), so it moves with the
   flows when the solution is exported.
4. Add a link to the app on the Publisher Guide page and in the Teams
   channel the publishers use.

## 7. Test (see the news README, Testing: *Publisher app*)

Start with `AppAutoPublish` = No and a test post on a test site. Then:

- the draft has the template's sections, **Internal Communications** as the
  author byline, and the page
  details you entered
- Expiry shows the right day and month (the flow writes dates as
  dd/mm/yyyy, the UK site format)
- a person outside the publisher group gets *Rejected* and no page is created
- an urgent request stays a draft until an urgent publisher publishes it

Only then set `AppAutoPublish` = Yes, if Communications wants non-urgent
posts published without a check.
