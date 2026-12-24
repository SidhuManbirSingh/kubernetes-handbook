# Day 25 Companion Labs — Cluster Observability & Debugging

These manifests match **Day 25 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the observable `ecommerce` Deployment (with `metrics-exporter` sidecar on `:9113`), its Service, and the Prometheus scrape `ConfigMap` in `order-system`:

```bash
kubectl apply -f working/
kubectl get deploy,pods,svc,cm -n order-system
kubectl logs -n order-system -l app=ecommerce -c metrics-exporter --tail=10
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Apply `ai-audit-broken/observability-ai.yaml` (after `00-namespace.yaml`) and spot the 3 observability bugs:

```bash
kubectl apply -f working/00-namespace.yaml
kubectl apply -f ai-audit-broken/observability-ai.yaml
```

Spot the 3 bugs:
1. `prometheus.io/port: "9999"` does not match `metrics-exporter` (`containerPort: 9113`).
2. Missing `memory` requests/limits on both containers break HPA memory targets and risk OOMs.
3. `prometheus-cybercheck-scrape` ConfigMap watches namespace `orders-prod` instead of `order-system`.
