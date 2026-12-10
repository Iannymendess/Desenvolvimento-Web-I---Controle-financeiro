const API_BASE = location.port === '3000' ? '' : 'http://localhost:3000';
const chaveUsuario = 'controleFinanceiro.usuario';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

let idEmEdicao = null;

// Converte um Date para o texto AAAA-MM-DD (formato usado no banco)
function paraIso(data) {
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${mes}-${dia}`;
}

function hoje() {
  return paraIso(new Date());
}

function obterUsuarioLogado() {
  try {
    const salvo = localStorage.getItem(chaveUsuario);
    if (!salvo) return null;
    const usuario = JSON.parse(salvo);
    if (!usuario || !usuario.id) return null;
    return usuario;
  } catch (erro) {
    return null;
  }
}

function salvarUsuarioLogado(usuario) {
  localStorage.setItem(chaveUsuario, JSON.stringify(usuario));
}

function sair() {
  localStorage.removeItem(chaveUsuario);
  location.href = 'index.html';
}

function mensagem(texto, sucesso = false) {
  const elemento = document.getElementById('mensagem');
  if (!elemento) return;
  elemento.textContent = texto;
  elemento.classList.toggle('sucesso', sucesso);
}

function emailValido(campo) {
  return campo.value.trim() !== '' && campo.validity.valid;
}

function formatarData(data) {
  return data.split('-').reverse().join('/');
}

async function lerRespostaJson(resposta) {
  const texto = await resposta.text();
  if (!texto) return {};
  return JSON.parse(texto);
}

// Cria um elemento HTML já com classe e texto (textContent evita XSS)
function criarElemento(tag, classe, texto) {
  const elemento = document.createElement(tag);
  if (classe) elemento.className = classe;
  if (texto !== undefined) elemento.textContent = texto;
  return elemento;
}

// Garante que só 'receita' ou 'despesa' viram classe CSS
function classeDoTipo(tipo) {
  return tipo === 'receita' ? 'receita' : 'despesa';
}

function nomeDoTipo(tipo) {
  return tipo === 'receita' ? 'Receita' : 'Despesa';
}

// Ex.: "+ R$ 1.000,00" para receita e "− R$ 200,00" para despesa
function valorComSinal(transacao) {
  const sinal = transacao.tipo === 'receita' ? '+ ' : '− ';
  return sinal + moeda.format(transacao.valor);
}

// Ex.: "João Pedro Silva" -> "JS"
function obterIniciais(nome) {
  const partes = nome.trim().split(/\s+/);
  const primeira = partes[0] ? partes[0][0] : '';
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (primeira + ultima).toUpperCase();
}

// ---------- Filtro por período (dashboard e transações) ----------
// O usuário escolhe as datas "De" e "Até". Campo vazio = sem limite
// (os dois vazios mostram todas as transações).

let periodoAtual = { inicio: '', fim: '' };

function descreverPeriodo(periodo) {
  if (periodo.inicio && periodo.fim) {
    return `Mostrando de ${formatarData(periodo.inicio)} a ${formatarData(periodo.fim)}`;
  }
  if (periodo.inicio) return `Mostrando a partir de ${formatarData(periodo.inicio)}`;
  if (periodo.fim) return `Mostrando até ${formatarData(periodo.fim)}`;
  return 'Mostrando todas as transações';
}

// Parte da URL da API com as datas escolhidas
function parametrosDoPeriodo() {
  let texto = '';
  if (periodoAtual.inicio) texto += `&dataInicio=${periodoAtual.inicio}`;
  if (periodoAtual.fim) texto += `&dataFim=${periodoAtual.fim}`;
  return texto;
}

function validarPeriodo(campoInicio, campoFim) {
  // badInput: data digitada pela metade ou inexistente
  if (campoInicio.validity.badInput || campoFim.validity.badInput) {
    return 'Informe datas válidas.';
  }
  if (campoInicio.value && campoFim.value && campoInicio.value > campoFim.value) {
    return 'A data inicial não pode ser depois da data final.';
  }
  return '';
}

// Liga a barra de período (botões Filtrar e Limpar) e lembra as datas
// neste navegador. aoMudar() recarrega os dados da página.
function prepararFiltroPeriodo(chave, aoMudar) {
  const formulario = document.getElementById('filtro-periodo');
  if (!formulario) return;

  const campoInicio = document.getElementById('periodo-inicio');
  const campoFim = document.getElementById('periodo-fim');
  const botaoLimpar = document.getElementById('periodo-limpar');
  const descricao = document.getElementById('periodo-descricao');
  const aviso = document.getElementById('mensagem-periodo');

  campoInicio.max = hoje();
  campoFim.max = hoje();

  function mostrar(periodo) {
    periodoAtual = periodo;
    campoInicio.value = periodo.inicio;
    campoFim.value = periodo.fim;
    descricao.textContent = descreverPeriodo(periodo);
    aviso.textContent = '';
    botaoLimpar.hidden = !periodo.inicio && !periodo.fim;
  }

  function aplicar(periodo) {
    mostrar(periodo);
    try {
      localStorage.setItem(chave, JSON.stringify(periodo));
    } catch (erro) { /* sem localStorage: só não lembra a escolha */ }
    aoMudar();
  }

  formulario.addEventListener('submit', function (evento) {
    evento.preventDefault();
    const erro = validarPeriodo(campoInicio, campoFim);
    if (erro) {
      aviso.textContent = erro;
      return;
    }
    aplicar({ inicio: campoInicio.value, fim: campoFim.value });
  });

  botaoLimpar.addEventListener('click', function () {
    aplicar({ inicio: '', fim: '' });
  });

  // Estado inicial: as últimas datas salvas (ou nenhuma = tudo)
  let inicial = { inicio: '', fim: '' };
  try {
    const salvo = JSON.parse(localStorage.getItem(chave));
    const dataOuVazio = function (valor) { return valor === '' || /^\d{4}-\d{2}-\d{2}$/.test(valor); };
    if (salvo && dataOuVazio(salvo.inicio) && dataOuVazio(salvo.fim) &&
        !(salvo.inicio && salvo.fim && salvo.inicio > salvo.fim)) {
      inicial = { inicio: salvo.inicio, fim: salvo.fim };
    }
  } catch (erro) { /* começa sem filtro */ }
  mostrar(inicial);
}

async function atualizarDashboard() {
  const usuario = obterUsuarioLogado();
  if (!usuario) return;

  const resposta = await fetch(`${API_BASE}/api/transacoes?usuarioId=${usuario.id}${parametrosDoPeriodo()}`);
  const dados = await lerRespostaJson(resposta);
  if (!resposta.ok) {
    throw new Error(dados.error || 'Erro ao buscar transações.');
  }

  let receitas = 0;
  let despesas = 0;
  dados.forEach(function (transacao) {
    if (transacao.tipo === 'receita') receitas += transacao.valor;
    else despesas += transacao.valor;
  });

  const saldo = receitas - despesas;
  const campoSaldo = document.getElementById('saldo');
  campoSaldo.textContent = moeda.format(saldo);
  campoSaldo.classList.toggle('negativo', saldo < 0);
  document.getElementById('receitas').textContent = moeda.format(receitas);
  document.getElementById('despesas').textContent = moeda.format(despesas);

  // Gráficos (js/graficos.js), carregado só no dashboard
  if (typeof iniciarGraficos === 'function') {
    iniciarGraficos(dados, periodoAtual);
  }

  const lista = document.getElementById('ultimas-transacoes');
  lista.replaceChildren();
  const ultimas = dados.slice(0, 5);

  if (ultimas.length === 0) {
    lista.appendChild(criarElemento('li', 'lista-vazia', 'Nenhuma transação neste período.'));
    return;
  }

  // Cada item: ícone (seta) | descrição + categoria e data | valor colorido
  ultimas.forEach(function (transacao) {
    const tipo = classeDoTipo(transacao.tipo);
    const item = criarElemento('li', 'transacao-item');

    const icone = criarElemento('span', `transacao-icone ${tipo}`);
    icone.setAttribute('aria-hidden', 'true');

    const info = criarElemento('div', 'transacao-info');
    info.append(
      criarElemento('span', 'transacao-descricao', transacao.descricao),
      criarElemento('span', 'transacao-meta', `${transacao.categoria} · ${formatarData(transacao.data)}`)
    );

    const valor = criarElemento('span', `transacao-valor valor-${tipo}`, valorComSinal(transacao));

    item.append(icone, info, valor);
    lista.appendChild(item);
  });
}

function iniciarEdicao(transacao) {
  idEmEdicao = transacao.id;
  document.getElementById('descricao').value = transacao.descricao;
  document.getElementById('valor').value = transacao.valor;
  document.getElementById('data').value = transacao.data;
  document.getElementById('tipo').value = transacao.tipo;
  document.getElementById('categoria').value = transacao.categoria;
  document.getElementById('destinatario').value = transacao.destinatario;
  document.getElementById('titulo-form').textContent = 'Editar transação';
  document.getElementById('btn-salvar').textContent = 'Salvar alterações';
  document.getElementById('btn-cancelar-edicao').hidden = false;
  mensagem('');
  // Leva o foco (e a rolagem) até o formulário, útil no celular
  document.getElementById('descricao').focus();
}

function cancelarEdicao() {
  idEmEdicao = null;
  const formTransacao = document.getElementById('form-transacao');
  const campoData = document.getElementById('data');
  formTransacao.reset();
  campoData.value = hoje();
  campoData.max = hoje();
  document.getElementById('titulo-form').textContent = 'Nova transação';
  document.getElementById('btn-salvar').textContent = 'Adicionar transação';
  document.getElementById('btn-cancelar-edicao').hidden = true;
}

async function atualizarTabela() {
  const usuario = obterUsuarioLogado();
  if (!usuario) return;

  const filtro = document.getElementById('filtro-tipo').value;
  const url = `${API_BASE}/api/transacoes?usuarioId=${usuario.id}&tipo=${encodeURIComponent(filtro)}${parametrosDoPeriodo()}`;
  const resposta = await fetch(url);
  const transacoes = await lerRespostaJson(resposta);

  if (!resposta.ok) {
    throw new Error(transacoes.error || 'Erro ao carregar transações.');
  }

  const tabela = document.getElementById('tabela-transacoes');
  tabela.replaceChildren();

  if (transacoes.length === 0) {
    const linha = criarElemento('tr', 'linha-vazia');
    const coluna = criarElemento('td', '', 'Nenhuma transação encontrada neste período.');
    coluna.colSpan = 6;
    linha.appendChild(coluna);
    tabela.appendChild(linha);
    return;
  }

  transacoes.forEach(function (transacao) {
    const tipo = classeDoTipo(transacao.tipo);
    const linha = document.createElement('tr');

    // Colunas: Descrição | Categoria | Data | Tipo | Valor | Ações
    const colunaTipo = criarElemento('td', 'col-tipo');
    colunaTipo.appendChild(criarElemento('span', `etiqueta ${tipo}`, nomeDoTipo(tipo)));

    linha.append(
      criarElemento('td', 'col-descricao', transacao.descricao),
      criarElemento('td', 'col-categoria', transacao.categoria),
      criarElemento('td', 'col-data', formatarData(transacao.data)),
      colunaTipo,
      criarElemento('td', `col-valor valor-${tipo}`, valorComSinal(transacao)),
      criarElemento('td', 'col-destinatario', transacao.destinatario)
    );

    const acoes = criarElemento('td', 'col-acoes');
    const grupoAcoes = criarElemento('div', 'acoes-tabela');

    const botaoEditar = document.createElement('button');
    botaoEditar.type = 'button';
    botaoEditar.className = 'botao-acao editar';
    botaoEditar.textContent = 'Editar';
    botaoEditar.setAttribute('aria-label', `Editar ${transacao.descricao}`);
    botaoEditar.addEventListener('click', function () {
      iniciarEdicao(transacao);
    });

    const botaoExcluir = document.createElement('button');
    botaoExcluir.type = 'button';
    botaoExcluir.className = 'botao-acao excluir';
    botaoExcluir.textContent = 'Excluir';
    botaoExcluir.setAttribute('aria-label', `Excluir ${transacao.descricao}`);
    botaoExcluir.addEventListener('click', async function () {
      try {
        const respDelete = await fetch(
          `${API_BASE}/api/transacoes/${transacao.id}?usuarioId=${usuario.id}`,
          { method: 'DELETE' }
        );
        if (!respDelete.ok) {
          const erro = await lerRespostaJson(respDelete);
          return mensagem(erro.error || 'Não foi possível excluir a transação.');
        }
        if (idEmEdicao === transacao.id) {
          cancelarEdicao();
        }
        await atualizarTabela();
        mensagem('Transação excluída.', true);
      } catch (erro) {
        mensagem('Erro ao conectar com o servidor.');
      }
    });

    grupoAcoes.appendChild(botaoEditar);
    grupoAcoes.appendChild(botaoExcluir);
    acoes.appendChild(grupoAcoes);
    linha.appendChild(acoes);
    tabela.appendChild(linha);
  });
}

// Marca link ativo no menu
const pagina = location.pathname.split('/').pop() || 'index.html';
document.querySelectorAll('nav a').forEach(function (link) {
  if (link.getAttribute('href') === pagina) {
    link.setAttribute('aria-current', 'page');
  }
});

// Configura botão de sair e exibe usuário logado nas páginas internas
const usuarioAtual = obterUsuarioLogado();
if (usuarioAtual && (pagina === 'index.html' || pagina === 'cadastro.html')) {
  location.href = 'dashboard.html';
}

const btnSair = document.getElementById('btn-sair');
const textoUsuario = document.getElementById('usuario-logado');

if (btnSair) {
  btnSair.addEventListener('click', sair);
}
// Menu lateral: nome, e-mail e iniciais do usuário; saudação no dashboard
if (usuarioAtual) {
  if (textoUsuario) {
    textoUsuario.replaceChildren(
      criarElemento('strong', '', usuarioAtual.nome),
      criarElemento('span', '', usuarioAtual.email)
    );
  }

  const avatar = document.getElementById('usuario-iniciais');
  if (avatar) avatar.textContent = obterIniciais(usuarioAtual.nome);

  const saudacao = document.getElementById('saudacao-nome');
  if (saudacao) saudacao.textContent = usuarioAtual.nome.trim().split(/\s+/)[0];
}

// Login
const formLogin = document.getElementById('form-login');
if (formLogin) {
  formLogin.addEventListener('submit', async function (evento) {
    evento.preventDefault();
    const email = document.getElementById('email');
    const senha = document.getElementById('senha').value;

    if (!emailValido(email)) return mensagem('Informe um e-mail válido.');
    if (!senha.trim()) return mensagem('Preencha a senha.');

    try {
      const resposta = await fetch(`${API_BASE}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.value.trim(), senha })
      });
      const dados = await lerRespostaJson(resposta);
      if (!resposta.ok) {
        return mensagem(dados.error || 'Não foi possível realizar o login.');
      }
      salvarUsuarioLogado(dados);
      location.href = 'dashboard.html';
    } catch (erro) {
      mensagem('Erro ao conectar com o servidor.');
    }
  });
}

// Cadastro de usuário
const formCadastro = document.getElementById('form-cadastro');
if (formCadastro) {
  formCadastro.addEventListener('submit', async function (evento) {
    evento.preventDefault();
    const nome = document.getElementById('nome').value.trim();
    const email = document.getElementById('email');
    const senha = document.getElementById('senha').value;
    const confirmacao = document.getElementById('confirmacao').value;

    if (!nome || !email.value.trim() || !senha.trim() || !confirmacao.trim()) {
      return mensagem('Preencha todos os campos.');
    }
    if (!emailValido(email)) return mensagem('Informe um e-mail válido.');
    if (senha.length < 6) return mensagem('A senha deve ter pelo menos 6 caracteres.');
    if (senha !== confirmacao) return mensagem('As senhas devem ser iguais.');

    try {
      const resposta = await fetch(`${API_BASE}/api/usuarios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nome,
          email: email.value.trim(),
          senha,
          confirmacao
        })
      });
      const dados = await lerRespostaJson(resposta);
      if (!resposta.ok) {
        return mensagem(dados.error || 'Não foi possível realizar o cadastro.');
      }
      formCadastro.reset();
      mensagem('Cadastro realizado com sucesso! Acesse o link de login para entrar.', true);
    } catch (erro) {
      mensagem('Erro ao conectar com o servidor.');
    }
  });
}

// Página de Transações (exige login)
const formTransacao = document.getElementById('form-transacao');
if (formTransacao) {
  if (!usuarioAtual) {
    location.href = 'index.html';
  } else {
    const campoData = document.getElementById('data');
    campoData.max = hoje();
    campoData.value = hoje();

    const filtrarTabela = function () {
      atualizarTabela().catch(function () {
        mensagem('Não foi possível filtrar as transações.');
      });
    };

    document.getElementById('filtro-tipo').addEventListener('change', filtrarTabela);
    prepararFiltroPeriodo('controleFinanceiro.periodo.transacoes', filtrarTabela);

    document.getElementById('btn-cancelar-edicao').addEventListener('click', function () {
      cancelarEdicao();
      mensagem('');
    });

    formTransacao.addEventListener('submit', async function (evento) {
      evento.preventDefault();
      const descricao = document.getElementById('descricao').value.trim();
      const campoValor = document.getElementById('valor');
      const valor = Number(campoValor.value);
      const data = campoData.value;
      const tipo = document.getElementById('tipo').value;
      const categoria = document.getElementById('categoria').value;
      const destinatario = document.getElementById('destinatario').value.trim();

      if (!descricao) return mensagem('Preencha a descrição.');
      if (!Number.isFinite(valor) || valor <= 0 || !campoValor.validity.valid) {
        return mensagem('Informe um valor maior que zero, com até duas casas decimais.');
      }
      if (!data || !campoData.validity.valid || data > hoje()) {
        return mensagem('Informe uma data válida que não seja futura.');
      }

      const corpo = {
        descricao,
        valor,
        data,
        tipo,
        categoria,
        destinatario,
        usuario_id: usuarioAtual.id
      };

      const editando = idEmEdicao !== null;
      const url = editando
        ? `${API_BASE}/api/transacoes/${idEmEdicao}`
        : `${API_BASE}/api/transacoes`;
      const metodo = editando ? 'PUT' : 'POST';

      try {
        const resposta = await fetch(url, {
          method: metodo,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(corpo)
        });
        const dados = await lerRespostaJson(resposta);
        if (!resposta.ok) {
          return mensagem(dados.error || 'Não foi possível salvar a transação.');
        }
        cancelarEdicao();
        await atualizarTabela();
        mensagem(editando ? 'Transação atualizada.' : 'Transação adicionada.', true);
      } catch (erro) {
        mensagem('Erro ao conectar com o servidor.');
      }
    });

    atualizarTabela().catch(function () {
      mensagem('Não foi possível carregar as transações.');
    });
  }
}

// Página de Dashboard (exige login)
if (document.getElementById('saldo')) {
  if (!usuarioAtual) {
    location.href = 'index.html';
  } else {
    const carregarDashboard = function () {
      atualizarDashboard().catch(function () {
        document.getElementById('ultimas-transacoes').replaceChildren(
          criarElemento('li', 'lista-vazia', 'Não foi possível carregar as transações do servidor.')
        );
        document.querySelectorAll('.grafico-area').forEach(function (area) {
          area.replaceChildren(criarElemento('p', 'grafico-vazio', 'Não foi possível carregar o gráfico.'));
        });
      });
    };

    prepararFiltroPeriodo('controleFinanceiro.periodo.dashboard', carregarDashboard);
    carregarDashboard();
  }
}
