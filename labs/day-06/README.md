# Day 6 Companion Labs — ConfigMaps, Secrets & Preventing Credential Leaks

These manifests match **Day 6 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the immutable `ecommerce-config`, `shipping-config`, `cc-api-creds` Secret, and hardened `cybercheck` Deployment (requires `cybercheck-sa` from Day 3):

```bash
kubectl apply -f working/
kubectl get cm,secret,deploy,pods -n order-system
kubectl exec -n order-system deploy/cybercheck -- id
kubectl exec -n order-system deploy/cybercheck -- cat /etc/creds/API_KEY
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/cybercheck-secrets-ai-pr.yaml` for 3 bugs:
1. Plaintext `cc_live_demo_9981` placed under `Secret.data` instead of `stringData` (fails Base64 validation).
2. `API_KEY` hardcoded in plaintext inside Deployment `env`.
3. `securityContext` sets `runAsUser: 0` and `privileged: true`.
