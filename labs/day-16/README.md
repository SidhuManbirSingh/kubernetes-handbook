# Day 16 Companion Labs — Container Hardening & Pod Security Standards

These manifests match **Day 16 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `restricted` Pod Security Standards namespace, `ecommerce-sa`, hardened `ecommerce` Deployment, and `ecommerce-svc`:

```bash
kubectl apply -f working/
kubectl get pods,svc -n order-system
kubectl exec -n order-system deploy/ecommerce -- id
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Test `ai-audit-broken/shipping-hardened-ai.yaml` with server-side dry-run to see Pod Security Admission **warnings** (`warn: restricted`) on the Deployment (note that `enforce: restricted` blocks Pods when the ReplicaSet tries to create them):

```bash
kubectl apply --dry-run=server -f ai-audit-broken/shipping-hardened-ai.yaml
```

Spot the 3 bugs:
1. `allowPrivilegeEscalation: true`, `capabilities.drop: ["NET_RAW"]`, and missing `seccompProfile` violate `restricted` PSS.
2. `nginx:1.27-alpine` runs as `root` (`UID 0`) with `runAsNonRoot: true` and no `runAsUser`.
3. `readOnlyRootFilesystem: true` with no `emptyDir` mounts crashes nginx on startup.
