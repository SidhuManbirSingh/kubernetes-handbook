# Day 23 Companion Labs — Networking Troubleshooting Playbook

These manifests match **Day 23 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the healthy `order-system` Services (`ecommerce` `:80 -> 8080`, `cybercheck` `:80 -> 8081`) and CoreDNS-aware `NetworkPolicy`:

```bash
kubectl apply -f working/
kubectl get svc,ep,networkpolicy -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Apply `ai-audit-broken/order-networking-ai.yaml` to reproduce empty `Endpoints`, a `502` / `Connection refused` `targetPort` mismatch, and blocked CoreDNS (`:53`) on `cybercheck`:

```bash
kubectl apply -f working/00-namespace-and-labels.yaml
kubectl apply -f ai-audit-broken/order-networking-ai.yaml
kubectl get svc,ep -n order-system
```

Spot the 3 bugs:
1. `shipping` Service selector `app: shipping-service` does not match `app: shipping`, leaving `Endpoints` empty.
2. `ecommerce` Service sets `targetPort: 80` instead of `8080`, causing `502 Bad Gateway` / `Connection refused`.
3. `cybercheck-lockdown` enables `Egress` without allowing CoreDNS port `53` (UDP/TCP) to `kube-system`.
