# Day 30 Companion Labs — Final Exam Cheatsheet & Golden Blueprint

These manifests match **Day 30 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the complete golden reference stack for `order-system`:

```bash
kubectl apply -f working/
kubectl get sa,role,rolebinding,sc,pvc,deploy,svc,hpa,netpol,pdb -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/final-boss-ai-pr.yaml` for 3 classic production traps:
1. `Service` selector `app: ecommerce-web` mismatches `app: ecommerce`.
2. `HPA` `scaleTargetRef.name: ecommerce-api` mismatches `ecommerce`.
3. `PodDisruptionBudget` `minAvailable: "100%"` blocks `kubectl drain`.
