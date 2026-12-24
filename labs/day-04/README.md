# Day 4 Companion Labs — Deployments, Rollouts & Health Probes

These manifests match **Day 4 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply `shipping` ("Ship Order") with `RollingUpdate` (`maxSurge: 1`, `maxUnavailable: 0`) and all three health probes:

```bash
kubectl apply -f working/
kubectl rollout status deploy/shipping -n order-system
kubectl get rs,pods,svc,endpointslices -n order-system -l app=shipping
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/shipping-ai-pr.yaml` for 3 subtle bugs:
1. `maxUnavailable: 100%` causes total downtime during rollouts.
2. `readinessProbe` checks port `8080` instead of `8082` (zero endpoints).
3. `livenessProbe` (`initialDelaySeconds: 1`, `failureThreshold: 1`) kills the app during its 8-second boot (`sleep 8`).
