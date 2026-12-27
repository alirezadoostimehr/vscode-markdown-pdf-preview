# Markdown PDF Preview for VS Code

Edit Markdown on the left and see the finished PDF on the right. The preview
refreshes as you type, including unsaved edits. **Export PDF** saves the same
pages you see in VS Code.

![Markdown source beside its PDF in VS Code, with a table, task list, quote, and code block](docs/side-by-side.png)

## Install

1. Download the `.vsix` file from the [latest GitHub release](https://github.com/alirezadoostimehr/vscode-markdown-pdf-preview/releases/latest).
2. In VS Code, open the Extensions view and select **…** → **Install from VSIX…**.
3. Select the downloaded file and open a Markdown document.

Use desktop VS Code 1.110 or later. The extension includes the PDF viewer,
fonts, and renderer. It works offline without a separate browser or PDF tool.

## Switch views

Click the **PDF file icon** at the top right of the editor. You can also run
**Markdown PDF: Choose View…** from the Command Palette.

| View | What happens |
| --- | --- |
| **Only Markdown** | Return to the source and close its preview. |
| **Only PDF** | Read the PDF in the current group. Your Markdown tab stays open with its edits intact. |
| **Markdown and PDF side by side** | Edit on the left and see the live PDF on the right. |

The same view picker is available in the PDF tab. Use the page number to jump
to a page, **−** and **+** to zoom, and the zoom percentage to fit the page
to the pane width.

Select **Export PDF** in the preview or run **Markdown PDF: Export PDF…** from
the Command Palette. Choose a destination to save the latest version. Opening
or saving Markdown alone creates no PDF file.

## Formatting and images

The extension lays out A4 pages with standard Markdown and GitHub-style
tables, task lists, strikethrough, and automatic links. Long code lines wrap,
and table headers repeat across pages. Try [the sample document](test/fixtures/Preview.md).

- Use relative paths to local PNG and JPEG images. In a trusted workspace,
  images must stay within the project folder. For a standalone file, use
  its containing folder.
- Remote, missing, or restricted images show their alt text. The same applies
  to images over 8 MiB or 16 megapixels. Restricted Mode keeps local images
  disabled.
- Raw HTML, LaTeX, and Mermaid source remain text. The bundled Roboto and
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
Run `npm run test:ui` to exercise the three modes, unsaved edits, and export
in an isolated VS Code profile. Set `VSCODE_EXECUTABLE` to the path of the
desktop application binary if needed. To test an installed package, set
`VSIX` to the package path and make the `code` CLI available on your PATH.

The code follows the [Google TypeScript style guide](https://google.github.io/styleguide/tsguide.html).
Run `npm run fix` to apply automatic formatting and lint fixes.

## About

This project is pure vibe coded.
