# Day 18 Companion Labs — CRDs, Operators & GitOps Fundamentals

These manifests match **Day 18 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
- `00-order-ca-issuer.yaml`: `cert-manager.io/v1` `Issuer` (`order-ca-issuer`) in `order-system`.
- `01-order-tls-cert.yaml`: `cert-manager.io/v1` `Certificate` (`order-tls-cert`) generating `order-tls-secret`.
- `02-customer-db-pg.yaml`: `postgresql.cnpg.io/v1` `Cluster` (`customer-db-pg`) with 3 instances.
- `03-argocd-order-app.yaml`: `argoproj.io/v1alpha1` `Application` (`order-system-app`) in `argocd` syncing `order-system`.

*(Note: Applying these CRs requires `cert-manager`, `CloudNativePG`, and `Argo CD` CRDs to be installed in your cluster.)*

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/crds-gitops-ai.yaml` to spot the 3 bugs:
1. `Certificate.spec.issuerRef.kind` is `ClusterIssuer` instead of namespaced `Issuer`.
2. Argo CD `Application` is placed in `namespace: order-system` instead of `namespace: argocd`.
3. `Application.spec.destination.namespace` is `default` instead of `order-system`, and `syncPolicy.automated` is missing.
