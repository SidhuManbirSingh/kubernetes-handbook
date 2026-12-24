# Day 28 Companion Labs — AI-Generated PR Audit Marathon

These manifests match **Day 28 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the production-hardened `cybercheck` RBAC, Deployment, Service, PDB, and NetworkPolicy:

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/
kubectl get sa,role,rolebinding,deploy,svc,pdb,netpol -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/cybercheck-ai-pr.yaml` for 3 subtle bugs:
1. `Role` grants `verbs: ["*"]` on all `secrets` instead of `get` on `cc-api-secret`.
2. `Service` `targetPort: 8080` mismatches `containerPort: 8443`.
3. `NetworkPolicy` enables `Egress` for `443` only, blocking DNS UDP/TCP `53`.
