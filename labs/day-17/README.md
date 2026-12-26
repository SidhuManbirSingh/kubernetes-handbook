# Day 17 Companion Labs — Helm & Kustomize Auditing

These manifests match **Day 17 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
- `helm-ecommerce/`: Helm Chart (`Chart.yaml`, `values.yaml`, `templates/deployment.yaml`) for `ecommerce` (passes `restricted` PSS).
- `kustomize-shipping/`: Kustomize Base + `prod` Overlay (`base/deployment.yaml`, `base/kustomization.yaml`, `overlays/prod/kustomization.yaml` with `configMapGenerator`, `images`, and `patches`, plus `overlays/prod/replicas-patch.yaml`).
- `rendered-ecommerce.yaml` & `rendered-shipping.yaml`: Pre-rendered plain YAML outputs for auditing.

```bash
# Render Helm chart offline
helm template ecommerce working/helm-ecommerce -n order-system

# Render Kustomize prod overlay offline
kubectl kustomize working/kustomize-shipping/overlays/prod
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/ai-packaging-broken.yaml` to spot the 3 packaging bugs:
1. `commonLabels` mutating immutable `Deployment.spec.selector.matchLabels`.
2. Mutable `newTag: latest` in production.
3. Rendered Helm Deployment missing `namespace: order-system` and `serviceAccountName: ecommerce-sa`.
