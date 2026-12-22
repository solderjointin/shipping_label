# Shipping Label Studio

A static, browser-based app for generating **A5 landscape shipping labels** from local YAML files. It can be hosted on GitHub Pages and keeps all label data in the browser.

## Features

- Open a local folder containing `*.yaml` / `*.yml` label files and logo images.
- Preview the A5 landscape (210 × 148 mm) layout: 40% left panel with logo and YAML `title`, 60% right panel with consignee on top and shipper below.
- Create a new label with a structured form and save it into the selected folder with a user-chosen file name.
- Edit existing YAML files in a raw editor with validation and live preview; save back to disk.
- Create a `template.yaml` starter file, including for an empty folder.
- Export a PDF or print from the browser using an A5 landscape page setup.
- Long text wraps and shrinks to fit the fixed A5 panels.
- No data leaves the browser; no server or upload is used.

## Browser support

| Browser | Folder access | Saving |
| --- | --- | --- |
| Chrome / Edge (and other Chromium browsers) | File System Access API directory picker | Writes directly to the selected folder |
| Firefox / Safari / fallback | Directory file picker | Files are downloaded; move them into your folder |

The app detects the browser capability automatically. On Chromium, the last folder is remembered and can be reconnected after a reload.

## Run locally

```bash
npm install
npm run dev
```

Other scripts:

```bash
npm test       # unit tests
npm run build  # type-check + production build into dist/
npm run preview
```

## YAML format

One label per file. `logo` is a path relative to the selected folder; paths outside that folder are rejected.

```yaml
title: "Shipping Label"
logo: "logo.png"
consignee:
  name: ""
  company: ""
  address: ""
  city: ""
  state: ""
  postalCode: ""
  country: ""
  phone: ""
  email: ""
  taxId: ""
shipper:
  name: ""
  company: ""
  address: ""
  city: ""
  state: ""
  postalCode: ""
  country: ""
  phone: ""
  email: ""
  taxId: ""
```

`address` may contain multiple lines. The app falls back to `logo.png` if the YAML `logo` path cannot be found.

## Usage

1. Click **Open folder** and choose the folder containing your YAML labels and logo.
2. Select a label in the sidebar to preview and edit its YAML.
3. Click **New label** to create a label from the form; the YAML file is saved to the selected folder.
4. Use **Create template.yaml** when the folder has no labels yet.
5. Use **Export PDF** for a downloaded A5 landscape PDF, or **Print** to open the browser print dialog.

The print stylesheet requests `A5 landscape`. If a browser print dialog overrides the orientation, select **Landscape** there.

## Deploy to GitHub Pages

A GitHub Actions workflow is included at `.github/workflows/deploy.yml`. After pushing this repository to GitHub:

1. Open **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Push to the `main` branch (or run the workflow manually).

Vite uses a relative base path (`base: './'`), so the built site works from a repository subpath such as `https://<user>.github.io/<repo>/`.

Alternatively, run `npm run build` and publish the contents of `dist/` with any static host.
