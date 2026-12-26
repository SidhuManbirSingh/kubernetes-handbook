# Day 21 Companion Labs — Week 3 Security & Cluster Admin Lab

These manifests match **Day 21 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `restricted` PSS namespace, `cybercheck-sa` least-privilege RBAC, hardened `cybercheck` Deployment, and `customer-db-pdb`, then audit Day 17's Kustomize overlay against `restricted` PSS:

```bash
kubectl apply -f working/
kubectl create secret generic cc-api-creds -n order-system \
  --from-literal=api-key=week3-secret --dry-run=client -o yaml | kubectl apply -f -
kubectl rollout status deployment/cybercheck -n order-system
kubectl auth can-i get secret/cc-api-creds -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
kubectl auth can-i list secrets -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
kubectl kustomize ../day-17/working/kustomize-shipping/overlays/prod \
  | grep -E "namespace:|runAsNonRoot:|RuntimeDefault|ALL"
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/week3-capstone-ai.yaml` **before** applying it. Spot the three bugs:
1. `serviceAccountName: default` instead of `cybercheck-sa`.
2. `securityContext` violates `restricted` PSS (`runAsNonRoot: false`, `allowPrivilegeEscalation: true`, root image, missing `drop: ["ALL"]` and `seccompProfile`).
3. `customer-db-pdb` placed in `default` namespace instead of `order-system`.
