# Kubernetes in the AI Era — Interactive 30-Day CKA Handbook

**Live Interactive Web Handbook:** https://sidhumanbirsingh.github.io/kubernetes-handbook/  
**Direct Full 30-Day Master PDF (400 pages):** https://sidhumanbirsingh.github.io/kubernetes-handbook/Kubernetes-in-the-AI-Era-30-Day-Handbook.pdf

> *"Master what's inside. Crack the CKA. Get hired."*

A complete, plain-English, 30-day textbook and lab repository for learning Kubernetes in the AI-coding era—focused **70%** on reading multi-file YAML, tracing the 4 File-Connection Chains, auditing AI-generated manifests, and debugging live clusters, and **30%** on fast `kubectl` imperative commands for the CKA exam.

## What's Inside (400 Pages &bull; 85,287 Words &bull; 157 YAML Labs &bull; 100% CNCF CKA Audited)

- **Part I — 8-Chart Black & White Print-Friendly Visual Learning Atlas:**
  1. 30-Day CKA Roadmap & Exam Weights
  2. Cluster Architecture Internals & Reconciliation Loop
  3. The **Online Order System** (`order-system`) Microservices Blueprint
  4. The 4 File-Connection Chains Visual Wiring Map (Traffic, Config/Secret, Storage, Identity)
  5. Workloads, Pod Lifecycle, Probes, QoS & Scheduling
  6. Networking, Service Discovery & Zero-Trust NetworkPolicies
  7. Storage Matrix, Hardening (`securityContext`/PSS), Helm/Kustomize/CRDs, `kubeadm` & `etcd`
  8. Master Troubleshooting Decision Tree & CKA Exam Speed Card
- **Chapter 0:** Top 25 Plain-English Keyword Glossary + Hyperlinked 30-Day CKA Progress Tracker with exact PDF page numbers
- **Days 1–30:** Full textbook chapters covering every CNCF CKA domain, including **2 full 17-scenario timed CKA Mock Exams** (Day 27 & Day 29), an **AI-Generated PR Audit Marathon** (Day 28), **Hire-Ready Interview Signals**, and **Day 30 Final Exam & Job-Interview Cheatsheet**
- **Companion Labs (`labs/day-01/`–`labs/day-30/`):** Working `order-system` manifests + broken AI-audit YAML challenges

## Interactive Web Features

- **Scribble & Study Pad:** Docked right-side sketch canvas with dot/lined/blank paper, multiple sheets, undo, PNG export, plus auto-saved Quick Notes
- **Draw on Page:** Overlay to circle arrows and annotate diagrams directly
- **Interactive Progress Checkboxes:** Saved in browser `localStorage`
- **One-Click Copy:** Copy buttons on all YAML and `kubectl` code blocks

## Rebuilding & Syncing Updates

```bash
# Inside E:\kubernetes-handbook
python scripts/validate-labs.py
npm run build

# Inside E:\kubernetes-handbook-web
node sync.mjs
git add -A
git commit -m "Sync updated handbook build"
git push origin main
```
