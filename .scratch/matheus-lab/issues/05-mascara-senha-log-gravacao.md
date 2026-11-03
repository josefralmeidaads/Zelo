# 05: Máscara da senha no log de gravação

**What to build:** A ferramenta que grava streams para a bateria nunca imprime usuário nem senha da URL no registro; hoje um log versionado traz a senha do DVR. Correção por TDD: reproduzir (a URL com senha aparece) → falha → máscara → passa.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Teste que falha antes e passa depois
- [ ] Toda ferramenta de gravação do repositório que loga URL usa a mesma máscara, inclusive o formato Xiongmai
- [ ] O log versionado com a senha vai para o inventário (ticket 02); não é reescrito
