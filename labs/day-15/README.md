# Day 15 Companion Labs — RBAC Security Chain

These manifests match **Day 15 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the namespace, ServiceAccounts (`cybercheck-sa`, `ecommerce-sa`, `shipping-sa`), least-privilege Role, RoleBinding, and `cybercheck` Deployment:

```bash
kubectl create secret generic cc-api-creds -n order-system --from-literal=api-key=demo-key --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/
kubectl auth can-i get secret/cc-api-creds -n order-system --as=system:serviceaccount:order-system:cybercheck-sa
kubectl auth can-i list secrets -n order-system --as=system:serviceaccount:order-system:cybercheck-sa
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/cybercheck-rbac-ai.yaml` **before** applying it. Spot the three bugs:
1. Cluster-wide `ClusterRole` + `ClusterRoleBinding` instead of namespaced `Role` + `RoleBinding`.
2. Missing `resourceNames: ["cc-api-creds"]` and dangerous `list`/`watch` verbs on `secrets`.
3. `subjects[0].namespace` set to `default` instead of `order-system`.

## 3. User CSR & Kubeconfig Practice (Section C & Section G Task 3)
Practice creating a `certificates.k8s.io/v1` `CertificateSigningRequest`, approving it with `kubectl certificate approve`, and registering a `kubeconfig` context (`kubectl config set-credentials` / `set-context` / `use-context`) using the walkthrough in Day 15 Section C.6 and Section G Task 3.
