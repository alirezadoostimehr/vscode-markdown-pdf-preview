# Markdown PDF Preview for VS Code

Choose a view once and it follows you from one Markdown file to the next.
Read in the file’s own tab or keep one live preview beside your editor.
Scroll either pane to follow the same passage in both. The preview reflows
as you resize it and updates as you type, including unsaved edits.

![Matching bars mark the selected table row in Markdown and the live preview](docs/side-by-side.png)

## Install

1. Download the `.vsix` file from the [latest GitHub release](https://github.com/alirezadoostimehr/vscode-markdown-pdf-preview/releases/latest).
2. In VS Code, open the Extensions view and select **…** → **Install from VSIX…**.
3. Select the downloaded file and open a Markdown document.

Use desktop VS Code 1.110 or later. The extension includes the PDF viewer,
fonts, and renderer. It works offline without a separate browser or PDF tool.

## Choose a view

Open a Markdown file and click the **book icon** in the editor toolbar.
You can also run **Markdown PDF: Choose View…** from the Command Palette.
Your choice applies to Markdown files you open or return to in this VS Code
profile, including after a restart. The initial view is **Only Markdown**.

| View | What happens |
| --- | --- |
| **Only Markdown** | Edit the source with the preview hidden. |
| **Only Preview** | Read formatted Markdown in the same tab. Use the book icon to switch back to editing. |
| **Markdown and Preview side by side** | Edit the source while a single preview in the secondary sidebar follows the active Markdown file. |

The preview fills the available width as you resize the pane or zoom out
in VS Code. Tables and code blocks that are too wide scroll horizontally
within the preview. Drag the divider to resize the sidebar. Switching to
another file type hides the preview until you return to Markdown.

## Follow your place

In **Markdown and Preview side by side**, scroll the source or the preview.
The other pane follows without moving your cursor. Move the cursor in
Markdown to mark the matching line in the preview with a small colored bar.
Click a passage in the preview to move the Markdown cursor to that line.
Dragging to select preview text leaves the cursor alone.

This also works in **PDF pages**. When several Markdown lines flow into one
paragraph, the marker shows the corresponding passage. Blank lines and
hidden Markdown syntax use the surrounding content for alignment.
The markers only appear in VS Code.

## Check page breaks and export

Select **PDF pages** inside the preview to see the A4 pages that will be
exported. The pages automatically fit the pane width. Use the page number
to jump to a page and **−** or **+** to zoom manually. Click **Fit width**
to restore automatic sizing. In a narrow sidebar, click the zoom percentage
between **−** and **+**. The back arrow returns to the continuous preview
without opening an extra tab.

Select **Export PDF** in either layout or run **Markdown PDF: Export PDF…**
from the Command Palette. Choose a destination to save the latest version.
The extension only writes a PDF when you export.

## Formatting and images

Both layouts support standard Markdown and GitHub-style tables, task lists,
strikethrough, and automatic links. In PDFs, long code lines wrap and table
headers repeat across pages. Try [the sample document](test/fixtures/Preview.md).

- Use relative paths to local PNG and JPEG images. In a trusted workspace,
  images must stay within the project folder. For a standalone file, use
  its containing folder.
- Remote, missing, or restricted images show their alt text. The same applies
  to images over 8 MiB or 16 megapixels. Restricted Mode keeps local images
  disabled.
- Raw HTML, LaTeX, and Mermaid source remain text. The PDF’s Roboto and
  Roboto Mono fonts have limited coverage for some scripts and emoji.

## Build and test

Use Node.js 22.13 or later and npm. From the repository root, run the
following commands.

```sh
npm ci
npm run check
npm test
npm run package
```

The package command produces a `.vsix` file in the repository root.
Run `npm run test:ui` to check the three modes, new files, window reloads,
scrolling, line selection, unsaved edits, and export in an isolated VS Code
profile. Set `VSCODE_EXECUTABLE` to the path of the desktop application binary
if needed. To test an installed package, set `VSIX` to the package path and
make the `code` CLI available on your PATH.

The code follows the [Google TypeScript style guide](https://google.github.io/styleguide/tsguide.html).
Run `npm run fix` to apply automatic formatting and lint fixes.

## About

This project is pure vibe coded.
