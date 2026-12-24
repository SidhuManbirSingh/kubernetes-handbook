# Day 22 Companion Labs — Workload Troubleshooting Playbook

These manifests match **Day 22 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the healthy baseline for `order-system` (`cc-api-creds` Secret, `ecommerce`, and `cybercheck`):

```bash
kubectl apply -f working/
kubectl get deploy,pods,secret -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Deploy the broken AI-generated workloads (after `00-namespace.yaml` and `01-cc-api-creds-secret.yaml` are applied) to observe real `OOMKilled`, `ImagePullBackOff`, and `CreateContainerConfigError` states:

```bash
kubectl apply -f working/00-namespace.yaml -f working/01-cc-api-creds-secret.yaml
kubectl apply -f ai-audit-broken/order-workloads-ai.yaml
kubectl get pods -n order-system -w
```

Spot the 3 bugs:
1. `ecommerce` allocates 64Mi RAM with `limits.memory: 32Mi`, causing `OOMKilled` (Exit Code 137).
2. `shipping` uses nonexistent tag `nginx:1.99.9-doesnotexist`, causing `ImagePullBackOff`.
3. `cybercheck` references `cc-api-creds-typo` instead of `cc-api-creds`, causing `CreateContainerConfigError`.
