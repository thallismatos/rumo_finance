# Regras de negócio do Rumo (resumo para quem for mexer no código)

## Princípios
1. Uma única fonte para cada número: nenhuma tela calcula dinheiro por conta própria.
2. Realizado ≠ previsto. Por padrão só o realizado entra nos totais (`incP` inclui os previstos).
3. Liquidado não se apaga: cancela-se (vai para `S.cfg.can`) e tudo fica no histórico (`S.cfg.log`).

## O que NÃO é receita nem despesa
- Transferência entre contas (a taxa é despesa separada, id `fee<id>`).
- Aplicação e resgate de investimento (o rendimento líquido entra no resultado do mês do resgate).
- Pagamento de fatura (liquida a obrigação do cartão; a compra já foi a despesa).

## Cartão
- Mês da fatura = mês da compra + (dia da compra > fechamento ? 1 : 0) + (vencimento <= fechamento ? 1 : 0).
- Só compras a partir do corte (`S.cfg.corte`) geram fatura; antes disso contam no mês da compra.
- Vencimento em fim de semana vai para o próximo dia útil.
- Pagamento parcial: `S.cfg.pgl`; ajuste do total: `S.cfg.ajs` (guarda a diferença).
- Parcelas: divididas em centavos; o resto vai para as primeiras.

## Saldo por conta
saldo inicial (`S.cfg.si`) + movimentos de `movs()` entre `S.cfg.ini` e hoje (receitas recebidas, despesas à vista,
aplicações, resgates líquidos, pagamentos de fatura, transferências). Previstos não entram.

## Investimentos (validados: 28/28 na V22)
- valor líquido = principal + rendimento bruto × (1 − IR); IR por dias corridos: ≤180: 22,5%; ≤360: 20%; ≤720: 17,5%; >720: 15%; LCI/LCA isentos.
- `% CDI`: (CDI acum fim / CDI acum início)^taxa · `IPCA+`: razão IPCA × (1+taxa)^(du/252) · `Pré`: (1+taxa)^(du/252) · `Selic+`: razão CDI × (1+taxa)^(du/252).
- Resgate só com data ≤ hoje; parcial divide a posição em duas.

## Patrimônio (`patNow()`)
contas + carteira (valor atual líquido) − faturas em aberto − dívidas que eu devo. O que terceiros devem a mim fica de fora.

## Projeção
Receita esperada = média de 6 meses fechados das receitas recorrentes; despesa = média de 6 meses.
Cenários: Conservador (CDI 10%, receita −10%, despesa +10%), Base, Otimista (CDI 14%, +10%, −10%).
