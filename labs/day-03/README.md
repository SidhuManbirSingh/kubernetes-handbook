# Day 3 Companion Labs — Pods, Multi-Container Patterns & Lifecycles

These manifests match **Day 3 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Ensure `order-system` namespace exists (from Day 2), then apply `cybercheck`:

```bash
kubectl apply -f working/
kubectl get sa,secret,deploy,pods,svc -n order-system -l app=cybercheck
```

Check the Init Container and Sidecar logs:

```bash
POD=$(kubectl get pods -n order-system -l app=cybercheck -o jsonpath='{.items[0].metadata.name}')
kubectl logs "$POD" -n order-system -c preflight-check
kubectl logs "$POD" -n order-system -c audit-sidecar
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/cybercheck-ai-pr.yaml` for 3 bugs:
1. Init Container `while true` loop never exits (`Init:0/1` forever).
2. `audit-sidecar` mounts `audit-data` instead of `audit-logs`.
3. `audit-sidecar` binds port `8081`, colliding with `cybercheck-api` in the same Pod.
