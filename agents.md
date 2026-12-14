AGENTS.md — Sistema de Delivery & Gestão Personalizável (Clone Oxe Menu + iFood + App Motoboy)

Este arquivo define as diretrizes arquiteturais, regras de negócio, sistema de personalização (White-Label), padrões de código e fluxos de validação obrigatórios para o desenvolvimento deste projeto.

1. Visão Geral e Stack Tecnológica

O sistema é uma plataforma unificada e 100% personalizável pelo painel administrativo para estabelecimentos alimentícios, composta por quatro módulos dentro de um único monorepo:

Vitrine Digital (/): Cardápio mobile-first com tema dinâmico (cores, logo, banner e layout configuráveis) e checkout rápido.

Painel Gestor, Personalização & Cozinha (/admin): KDS (Kitchen Display System) em tempo real, estúdio de personalização da loja, gestão de cardápio, cupons, taxas e despacho de entregas.

Portal do Entregador (/entregador): Interface PWA mobile-first com rastreamento GPS e extrato de ganhos diários.

Conector iFood (/api/ifood/*): Serviço de sincronização e aceite automático de pedidos externos.

Stack Obrigatória

Framework: Next.js (App Router) com TypeScript (strict: true).

Estilização & UI: Tailwind CSS (com CSS Variables dinâmicas para tema) + shadcn/ui + ícones lucide-react.

Banco de Dados, Auth & Realtime: Supabase (PostgreSQL, Supabase Auth, Supabase Realtime, Supabase Storage).

Validação & Formulários: React Hook Form + Zod.

Gerenciamento de Estado (Carrinho): Zustand com persistência em localStorage.

Testes Automatizados: Vitest.

2. Estrutura de Diretórios Esperada

src/
├── app/
│   ├── (store)/                 # Vitrine pública do cliente (mobile-first, tema dinâmico)
│   ├── admin/                   # Painel administrativo, personalização e KDS
│   │   ├── personalizacao/      # Editor visual de identidade, cores, banners e regras
│   │   └── pedidos/[id]/cupom/  # Rota dedicada para impressão térmica 80mm
│   ├── entregador/              # Módulo PWA do motoboy (GPS + Ganhos)
│   └── api/
│       ├── ifood/               # Polling, aceite automático e mudança de status iFood
│       └── orders/              # Criação e atualização unificada de pedidos
├── components/
│   ├── ui/                      # Componentes base shadcn/ui
│   ├── store/                   # ThemeProvider dinâmico, vitrine, modal de produto e carrinho
│   ├── admin/                   # Kanban de pedidos, alertas sonoros, preview ao vivo e CRUD
│   └── courier/                 # Cards de corrida, WakeLock e resumo financeiro
├── lib/
│   ├── supabase/                # Clientes server.ts, client.ts e middleware.ts
│   ├── ifood/                   # Cliente HTTP autenticado e parser de payload iFood
│   └── utils/                   # Formatadores de moeda (BRL), gerador de link WhatsApp, cálculo de tema
└── types/                       # Tipagens globais do banco e contratos de API


3. Personalização Total no Painel (Estilo Oxe Menu)

Tudo o que define a aparência e o comportamento comercial da loja deve ser editável em /admin/personalizacao com preview em tempo real e refletido imediatamente na vitrine:

3.1. Identidade Visual e Layout Dinâmico

Cores da Marca (CSS Variables): O admin escolhe primary_color (botões, badges, destaques), secondary_color, background_color e header_style (claro/escuro). A vitrine injeta essas cores via CSS Variables no root (--brand-primary, --brand-secondary, etc.), garantindo contraste legível nos botões.

Mídia da Loja: Upload direto para o Supabase Storage de Logo, Banner de Capa (desktop e mobile) e Favicon.

Layout de Exibição dos Produtos: Alternância configurável entre visualização em Lista (clássica, estilo delivery) ou Grade (Grid 2 colunas), além da opção de exibir/ocultar seção de "Mais Pedidos" e banners promocionais em carrossel.

Textos e Contato: Nome da loja, bio/descrição curta, endereço físico, link do Instagram, WhatsApp de pedidos e mensagem personalizada de rodapé ou de loja fechada.

3.2. Regras Comerciais Configuráveis (Feature Flags)

O estabelecimento pode ativar ou desativar recursos conforme o seu modelo de operação:

Horário de Funcionamento Automático: Grade por dia da semana (ex: Ter–Dom, 18:00 às 23:30) com botão de override manual (Abrir agora / Fechar agora emergencial).

Modalidades Ativas: Toggle independente para habilitar/desabilitar Entrega (Delivery), Retirada no Balcão e Consumo no Local (Mesa).

Formas de Pagamento Aceitas: Ativar/desativar individualmente PIX (com chave Pix copiável configurável), CARD_ON_DELIVERY (com bandeiras aceitas) e CASH (com regra de troco).

Regra de Produtos Fracionados (Opcional): Suporte configurável por categoria/produto para itens meio-a-meio (ex: pizzas), permitindo escolher a regra de cobrança: maior valor ou média proporcional.

Cupons de Desconto: Ativação de cupons por código (PERCENTAGE ou FIXED_AMOUNT), valor mínimo de pedido, limite de usos e data de validade.

Personalização do Cupom 80mm: Cabeçalho e mensagem de rodapé customizáveis (ex: "Obrigado pela preferência! Siga @sualoja").

4. Regras de Negócio Críticas

4.1. Cardápio, Variações e Carrinho (Vitrine)

Status da Loja: Respeita o override manual ou a grade opening_hours_json no fuso America/Maceio. Se fechada, permite navegar mas bloqueia a finalização do pedido com aviso personalizado.

Grupos de Complementos/Adicionais: Todo produto pode possuir 0 ou mais grupos de complementos com min_select e max_select.

Se min_select > 0, o grupo é obrigatório e o botão "Adicionar ao Carrinho" permanece desabilitado até atingir o mínimo.

Preço final do item: (preco_base + soma(preco_adicionais_selecionados)) * quantidade (ou regra de fracionamento quando aplicável).

Cálculo de Entrega, Cupom e Troco:

DELIVERY: exige seleção de bairro cadastrado com taxa fixa (ou regra de taxa grátis acima de free_delivery_min_value, se configurado).

PICKUP: taxa R$ 0,00.

CASH: exibe campo "Troco para quanto?" e valida se o valor é maior ou igual ao total líquido (após desconto de cupom).

Checkout sem Login Obrigatório: Nome, Telefone (WhatsApp) e Endereço. Após salvar no Supabase, oferece redirecionamento imediato para https://wa.me/{STORE_WHATSAPP}?text={RESUMO_FORMATADO}.

4.2. Unificação de Pedidos e Integração iFood

Modelo Único: Pedidos da vitrine própria (origin: 'OWN_MENU') e do iFood (origin: 'IFOOD') são gravados na mesma tabela orders.

Aceite Automático iFood:

/api/ifood/poll consulta eventos pendentes (GET /order/v1.0/events:polling) e envia acknowledgement (POST /order/v1.0/events/acknowledgment).

Para PLACED, se auto_accept_ifood estiver ativo, busca detalhes, persiste no Supabase e dispara POST /order/v1.0/orders/{id}/confirm.

Mudanças de status no /admin (PREPARING -> DISPATCHED -> CONCLUDED) refletem na API do iFood quando origin === 'IFOOD'.

4.3. Módulo do Motoboy (PWA, GPS e Ganhos)

Acesso Restrito: Apenas usuários autenticados com role = 'COURIER' acessam /entregador.

Rastreamento GPS:

Com pedido DISPATCHED, solicita navigator.geolocation.watchPosition e ativa Screen Wake Lock API.

Envia lat, lng e updated_at ao Supabase a cada 10 segundos.

Botões de deep-link direto para Google Maps e Waze.

Cálculo de Ganhos do Dia:

Registra courier_id, delivered_at e courier_fee.

Exibe em destaque o consolidado do dia atual (fuso America/Maceio): Entregas concluídas e Total ganho hoje (R$).

5. Modelagem Mínima do Banco de Dados (Supabase)

Todas as tabelas devem possuir Row Level Security (RLS) habilitado:

profiles: id, full_name, phone, role (ADMIN | COURIER), active.

store_settings: name, description, logo_url, banner_url, favicon_url, whatsapp, instagram_url, address_text, is_open, opening_hours_json, min_order_value, free_delivery_min_value, auto_accept_ifood, theme_json (primary_color, secondary_color, layout_mode, show_featured), features_json (enable_delivery, enable_pickup, enable_coupons, payment_methods, pix_key, receipt_footer_text).

coupons: id, code, discount_type (PERCENTAGE | FIXED), discount_value, min_order_value, max_uses, current_uses, expires_at, active.

neighborhoods: id, name, delivery_fee, courier_fee, estimated_minutes, active.

categories: id, name, sort_order, active.

products: id, category_id, name, description, base_price, image_url, is_featured, allow_fractional, fractional_pricing_rule, available.

addon_groups: id, product_id, name, min_select, max_select, sort_order.

addon_items: id, group_id, name, price, available.

orders: id, display_number, origin, external_id, status, customer_name, customer_phone, delivery_type, address_json, neighborhood_id, coupon_code, discount_amount, subtotal, delivery_fee, total, payment_method, change_for, courier_id, courier_fee, created_at, delivered_at.

order_items: id, order_id, product_name, quantity, unit_price, addons_json, notes.

courier_locations: courier_id (PK), lat, lng, updated_at.

6. Diretrizes de Interface e Impressão

Mobile-First Estrito: As rotas / e /entregador devem ser projetadas primariamente para viewports de 375px a 430px, com botões de toque amplos (mínimo 44px de altura) e navegação acessível com uma mão.

Painel KDS (/admin):

Assina alterações da tabela orders via Supabase Realtime para atualizar os cards sem reload.

Emite alerta sonoro contínuo ou repetitivo enquanto houver pedido PENDING.

Cupom Térmico 80mm (/admin/pedidos/[id]/cupom):

Estilizado com @media print para largura exata de 80mm, fonte monoespaçada de alto contraste, margens zeradas (@page { margin: 0; }), exibindo o cabeçalho/rodapé personalizado da loja e ocultando menus/botões.

7. Regras de Execução e Protocolo Obrigatório de Testes (Antigravity)

Planejamento Antes da Execução: Sempre inicie novas funcionalidades ou refatorações estruturais gerando um Implementation Plan antes de criar ou editar múltiplos arquivos.

Desenvolvimento Incremental: Nunca tente implementar Vitrine, Admin, Personalização, PWA Motoboy e iFood API de uma só vez. Conclua e valide cada módulo antes de iniciar o próximo.

Tipagem e Segurança:

Nunca exponha chaves secretas (SUPABASE_SERVICE_ROLE_KEY, IFOOD_CLIENT_SECRET) em componentes client-side ('use client').

Todo cálculo financeiro (subtotal, cupons, taxas, frete grátis, total e repasse do motoboy) deve ser revalidado no servidor antes de persistir no banco.

7.1. Bateria Obrigatória de Testes a Cada Atualização

Nenhuma alteração de código pode ser considerada concluída sem passar por todas as etapas abaixo:

Verificação Estática e Tipagem:

Executar npx tsc --noEmit e npm run lint no terminal após qualquer edição. Corrigir 100% dos erros antes de prosseguir.

Testes Automatizados de Regras de Negócio (Vitest):

Toda lógica crítica criada ou modificada deve ter testes unitários/integração correspondentes e executados via npm test:

Validação de grupos de adicionais (min_select / max_select) e regra de fracionamento (quando ativa).

Cálculo de subtotal, aplicação de cupom, regra de frete grátis, taxa por bairro, total e validação de troco.

Bloqueio de pedido quando store_settings.is_open === false ou fora do horário configurado.

Parser de payload e idempotência (external_id) do conector iFood.

Cálculo de ganhos diários do motoboy no fuso America/Maceio.

Verificação de Build:

Executar npm run build sempre que houver alteração em rotas, Server Actions, APIs, dependências ou componentes compartilhados.

Validação Funcional e Visual no Navegador Integrado:

Abrir a aplicação rodando localmente no navegador do Antigravity e testar de ponta a ponta o fluxo alterado:

Vitrine (/) e Motoboy (/entregador): testar obrigatoriamente em viewport mobile (390x844), validando também a aplicação das cores/layout dinâmicos do tema.

Admin (/admin), Personalização (/admin/personalizacao) e Cupom (80mm): testar em viewport desktop (1280x800).

Inspecionar o console do navegador e a aba Network para garantir zero erros de runtime, hydration ou requisições 4xx/5xx inesperadas.

Critério de Conclusão (Definition of Done):

Se qualquer teste, build ou verificação no navegador falhar, o agente deve diagnosticar, corrigir e re-executar toda a bateria afetada até obter aprovação completa, reportando no resumo final quais testes foram executados e seus resultados.

### Commit Automático Após Validação
- Somente execute o commit se TODOS os comandos de validação passarem com código de saída 0: `npx tsc --noEmit`, `npm run lint`, `npm test` e `npm run build`.
- Se qualquer validação falhar, NÃO faça commit; corrija o problema e reexecute tudo primeiro.
- Antes do commit, execute `git status --short` e verifique se não há arquivos sensíveis ou temporários (`.env*`, chaves, dumps, builds locais fora do `.gitignore`).
- Faça `git add` apenas dos arquivos relevantes da tarefa e execute `git commit -m "<tipo>: <resumo claro em português>"` seguindo Conventional Commits (`feat:`, `fix:`, `refactor:`, `chore:`).
- NÃO faça `git push --force`, `git reset --hard` nem altere commits antigos. Faça `git push` apenas se o usuário autorizar explicitamente no prompt.