OFFICEFLOW — LOCAL PROJECT & OFFICE WORK MANAGER
================================================

START OFFICEFLOW (WINDOWS)
1. Extract the complete ZIP file to a folder.
2. Double-click "Start OfficeFlow.bat".
3. Your browser opens OfficeFlow at http://127.0.0.1:8765.
4. Keep the black command window open while you use OfficeFlow.
5. To stop OfficeFlow, close the command window or press Ctrl+C in it.

Python is used only to serve the local app. It uses Python's built-in tools;
no extra packages, npm, database server, internet connection, or login are
required. If Python is not installed, the launcher opens index.html directly.
For the most reliable file attachments and local storage, use the localhost
launcher when Python is available.

WHAT IS INCLUDED
----------------
1. PROJECTS
   - Create multiple projects with a name and description.
   - Browse projects in a searchable card dashboard.
   - Each project has its own separate workspace and records.

2. TASKS
   - Add, edit, and delete tasks.
   - Add details, priority, and due dates.
   - Drag tasks between To do and Done.
   - The checkbox also moves a task to Done or reopens it.

3. ARTICLES
   - Add article topics, titles, notes, and an optional URL.
   - Three drag-and-drop columns: Topic, Doing, and Done.
   - Existing records from the previous Blog Tracker are migrated to Articles:
     Pending -> Topic, Live -> Done, other production stages -> Doing.
   - The original workflow stage is retained in each migrated record.

4. RESEARCH / COMPETITORS
   - Save a title, URL/reference link, and long-form text notes.
   - Attach PDFs, Markdown, Word, Excel, CSV, images, ZIP files, and other files.
   - Search saved research by title, URL, notes, and filename.

5. AUDIT
   - Log issues, errors, broken URLs, SEO problems, and other project defects.
   - Add issue type, severity, status, affected URL, notes, and evidence files.
   - Track Open, Investigating, and Resolved issues.
   - Search and filter audit records.

6. STRATEGY
   - Save strategies, plans, decisions, and ideas as text notes.
   - Add a category, implementation status, reference URL, and attachments.
   - Categories include SEO, Content, Marketing, Product, Development,
     Operations, and Other.

7. BACKUP
   - Export a JSON backup containing all project records and attached files.
   - Import a previous OfficeFlow JSON backup to restore the workspace.
   - Export backups regularly, especially before clearing browser data or
     moving to another computer.

DATA & PRIVACY
--------------
OfficeFlow is a local application. Project records are saved in this browser's
local storage and uploaded files are saved in this browser's IndexedDB. They
are not sent to an online account or remote server. The Python launcher serves
the app only on this computer at 127.0.0.1.

Browser data is specific to the browser and profile being used. Clearing site
data, using another browser/profile, or using another computer will not bring
your workspace across automatically. Use Export backup and keep the JSON file
somewhere safe. Import that backup on the other browser/computer to restore it.

ATTACHMENTS
-----------
- Each individual attachment can be up to 50 MB.
- Attachments are saved inside the browser's local database.
- File chips download the attached original file when clicked.
- Links open in a new browser tab.
- Export Backup includes attached files in the JSON backup. Large attachments
  can make the backup file large as well.

TECHNICAL NOTES
---------------
Local address: http://127.0.0.1:8765
Launcher: Start OfficeFlow.bat
Main page: index.html
Application logic: app.js
Styles: styles.css
