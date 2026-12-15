# Ajan arayüzleri: masa başı bulgular

> 2026-12-15 · Kaynak: araştırma alt ajanının raporu (web, birincil kaynaklar, GitHub API).
> Yerel olarak doğrulanmadı; uygulamalı denemede kontrol edilecek.

| Kriter | OpenCode | Goose | LibreChat | Open WebUI |
|---|---|---|---|---|
| Lisans | MIT [H1] | Apache-2.0 [H5] | MIT [H9] | Özel lisans: BSD-3 + marka maddesi, CLA [H13] |
| Son sürüm | v2.5.1, 2026-12-09 [H2] | v1.63.0, 2026-12-10 [H6] | v0.8.9, 2026-11-17 (ön sürüm) [H10] | v0.14.0, 2026-12-07 [H14] |
| Skill desteği | Yerleşik; `.claude/skills`, `.agents/skills` okur; kademeli yükleme [H3] | Yerleşik; `.agents/skills`, `.claude/skills` okur; kademeli [H7] | Yerleşik; yükleme ile (klasör keşfi yok), en çok 100 [H11] | Yerleşik; içe aktarma ile; betikler çalıştırılmaz [H15] |
| Ajan başına model | Var: ajan ve alt ajan frontmatter'ında `model:` [H4] | Ortam değişkeni veya tarif (recipe) ile [H8] | Ajan başına model [H12] | NOT_FOUND |
| MCP | Var | Var (eklenti sistemi MCP) | Var | Yalnız Streamable HTTP; stdio için mcpo |
| Onay adımı | allow/ask/deny, ajan başına | Manuel, akıllı onay, araç başına | Araç başına | Onay penceresi |
| Betik çalıştırma | Kabuk; sandbox NOT_FOUND | Kabuk; sandbox kaldırıldı | Ayrı Code Interpreter sandbox servisi | Open Terminal / kod yorumlayıcı |
| Maliyet kaydı | `opencode stats --models` | Masaüstünde tahmini, model başına | Veritabanında token işlemleri | Yönetici analitiği (varsayılan kapalı) |
| Arayüz | TUI, masaüstü, web | Masaüstü, CLI | Web (çok kullanıcılı) | Web |

Kaynaklar:
- [H1–H4] https://github.com/anomalyco/opencode (eski adı sst/opencode),
  https://opencode.ai/docs/skills/ , https://opencode.ai/docs/agents/ , https://opencode.ai/docs/providers/
- [H5–H8] https://github.com/aaif-goose/goose (eski adı block/goose),
  https://goose-docs.ai/docs/guides/context-engineering/using-skills ,
  https://goose-docs.ai/blog/2026/02/23/goose-v1-25-0/
- [H9–H12] https://github.com/LibreChat-AI/LibreChat , https://www.librechat.ai/docs/features/skills
- [H13–H15] https://github.com/open-webui/open-webui/blob/main/LICENSE ,
  https://docs.openwebui.com/features/skills/

Mevcut araçlar: Claude Code bir ağ geçidine bağlanabilir ama Anthropic, Claude dışı modellere
yönlendirmeyi desteklemiyor (https://code.claude.com/docs/en/llm-gateway). Codex CLI özel
sağlayıcı tanımlayabiliyor; ajan başına model yerine profil başına model.
