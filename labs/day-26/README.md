# Day 26 Companion Labs — CKA Exam Speed & Strategy

These manifests match **Day 26 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the imperatively generated `shipping` manifests (`Namespace`, `ConfigMap`, `Deployment`, `Service`) in `order-system`:

```bash
kubectl apply -f working/
kubectl get deploy,svc,ep,cm -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Test `ai-audit-broken/cka-speed-ai.yaml` with server-side dry-run to watch `Job/order-check` fail validation and spot the namespace mismatch:

```bash
kubectl apply -f working/00-namespace.yaml
kubectl apply --dry-run=server -f ai-audit-broken/cka-speed-ai.yaml
```

Spot the 3 bugs:
1. `Deployment/ecommerce` is in `namespace: default` instead of `order-system`, leaving `Service/ecommerce` with empty `Endpoints`.
2. `Job/order-check` sets `restartPolicy: Always`, which is rejected by `kube-apiserver` (must be `Never` or `OnFailure`).
3. `Deployment/ecommerce` omits `resources.requests` and `resources.limits`.
