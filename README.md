# Sah Family Tree

An ASP.NET Core MVC family-record application. Person details, relationships, parentage, and partners are stored in a local SQLite database and can be exported as a JSON file.

## Run locally

```powershell
dotnet run
```

Open the localhost URL printed by ASP.NET Core. The database is created automatically at `App_Data/family-records.db`. This database directory is ignored by Git so family records are not included in repository commits.

Use **Export JSON** to download the records currently in the database. The export contains the saved people and their editable details.

The home page shows saved people as an interactive family tree, with a list view, search, branch filters, and zoom controls. Choose parents from the saved people when editing a record; partner connections are inferred by matching names in **Partner(s)**. Gender icons distinguish male and female people on the tree and in the list. Select a person card to edit that record, or use **Add child** / **Add parent** beneath a card (also available in the people list) to create a related record.

A fresh database contains no family records. Keep real family data out of source control and do not expose the app publicly without adding authentication and access controls.
