# Kubernetes in the AI Era — Interactive Web Edition

Live GitHub Pages site: **https://sidhumanbirsingh.github.io/kubernetes-handbook/**

An interactive static web edition of *Kubernetes in the AI Era: A 30-Day Handbook to Reading, Tracing, Debugging, and Passing the CKA Exam*, featuring:

- **8-Chart Visual Learning Atlas** + **Chapter 0** + **30-Day Handbook**
- **Scribble & Study Pad** (docked right-side sketch canvas with dot/lined/blank paper, multiple sheets, undo, PNG export, plus auto-saved Quick Notes)
- **Draw on Page** overlay to circle arrows and annotate diagrams directly
- **Interactive 30-Day Progress Checkboxes** saved in your browser's `localStorage`
- **One-Click Copy** buttons on all YAML and `kubectl` code blocks

## Re-syncing Future Handbook Updates

After rebuilding `E:\kubernetes-handbook\dist\index.html`, run:

```bash
node sync.mjs
git add .
git commit -m "Sync updated handbook build"
git push
```
