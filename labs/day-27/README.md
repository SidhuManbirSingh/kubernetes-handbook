# Day 27 Companion Labs — CKA Mock Exam #1 (17 Timed Scenarios)

These manifests match **Day 27 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the core `order-system` RBAC, `fast-ssd` StorageClass/PVC, `ecommerce` Deployment/HPA, and `customer-db` NetworkPolicy/PDB:

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/
kubectl get sa,role,rolebinding,sc,pvc,deploy,hpa,netpol,pdb -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/mock-exam-1-ai-pr.yaml` for 3 subtle bugs:
1. `RoleBinding` references non-existent ServiceAccount `order-auditor-sa` instead of `order-auditor`.
2. `PVC` requests `ReadWriteMany` on `fast-ssd` instead of `ReadWriteOnce`.
3. `NetworkPolicy` allows port `5433` instead of PostgreSQL port `5432`.
