# Day 1 Companion Labs — Cluster Architecture & Traffic Wiring

These manifests match **Day 1 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the core `order-system` namespace and `ecommerce` service:

```bash
kubectl apply -f working/
kubectl get deploy,svc,pods,endpointslices -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/ecommerce-ai-pr.yaml` **before** applying it, or apply it to a test cluster to watch how Kubernetes accepts broken wiring silently:

```bash
kubectl apply -f ai-audit-broken/ecommerce-ai-pr.yaml
kubectl get endpointslices -n order-system
```

Notice that `ecommerce-svc` has **no endpoints** because `spec.selector` (`app: ecommerce-web`) does not match `app: ecommerce`.
