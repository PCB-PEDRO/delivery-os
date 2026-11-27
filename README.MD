# 🍔 Delivery OS — Plataforma White-Label de Delivery, KDS e PDV

Sistema completo e personalizável (**White-Label**) para gestão de restaurantes, lanchonetes e operações de delivery. Desenvolvido com foco em performance, segurança server-side e operação unificada em tempo real.

## ✨ Principais Funcionalidades

* **Vitrine Digital Mobile-First (`/`):** Cardápio dinâmico com personalização em tempo real (`theme_json` e `features_json`), adicionais com regras de mínimo/máximo, cupons de desconto, cálculo de frete por bairro e envio direto para o WhatsApp.
* **Painel Administrativo & KDS em Tempo Real (`/admin`):**
  * Kanban de pedidos (`Novos`, `Em Preparo`, `Saiu para Entrega`, `Concluídos`) sincronizado via **Supabase Realtime** com alerta sonoro (Web Audio API).
  * **PDV / Balcão integrado na mesma tela** (atalho `F2` / `Ctrl+K`) para lançamento rápido de pedidos de balcão, mesa, retirada ou delivery.
  * **Comandas / "Pagar Depois":** controle de contas em aberto com aba dedicada (`A Receber`) e baixa rápida de pagamento.
  * **Cupom Térmico 80mm:** rota otimizada com `@media print` para impressoras térmicas não fiscais.
  * **Estúdio White-Label & CRUDs:** gestão de cardápio (com upload para Supabase Storage), bairros, cupons, horários de funcionamento e identidade visual com preview ao vivo.
* **App PWA do Entregador (`/entregador`):** Interface mobile de alto contraste instalável, recebimento de corridas em tempo real, deep-links para Google Maps/Waze/WhatsApp, rastreamento GPS em rota (`courier_locations`) e extrato de ganhos por período.
* **Integração iFood (Merchant API v2):** Polling de eventos com acknowledgment obrigatório, webhook com validação HMAC-SHA256, sincronização bidirecional de status e simulador interno de pedidos para testes.
* **Segurança & Confiabilidade:** Recálculo de preços 100% server-side, validação de payloads com Zod, proteção de rotas via Middleware + RLS no PostgreSQL e controle de acesso por função (`ADMIN` / `COURIER`).

---

## 🛠️ Stack Tecnológica

* **Framework:** Next.js 15 (App Router) + React + TypeScript
* **Estilização & UI:** Tailwind CSS + shadcn/ui
* **Estado & Validação:** Zustand + Zod
* **Backend & Banco de Dados:** Supabase (PostgreSQL, Auth, Realtime e Storage)
* **Testes:** Vitest (63+ testes unitários e de integração)

---

## 🚀 Como Rodar Localmente

### 1. Clonar e instalar dependências
```bash
git clone [https://github.com/PCB-PEDRO/delivery-os.git](https://github.com/PCB-PEDRO/delivery-os.git)
cd SEU-REPOSITORIO
npm install