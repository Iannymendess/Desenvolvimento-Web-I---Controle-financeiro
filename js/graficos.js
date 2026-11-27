// =========================================================
// Gráficos do dashboard
// Desenhados em SVG com JavaScript puro (sem bibliotecas):
//  - "Despesas por categoria": barras, pizza ou tabela
//  - "Receitas x despesas" mês a mês: colunas, linhas ou tabela
// As cores ficam no CSS (variáveis --grafico-*); aqui só usamos os nomes.
// O js/script.js chama iniciarGraficos(transacoes, periodo) depois de buscar
// os dados do período escolhido no filtro (e fornece a função hoje()).
// =========================================================

const SVG_NS = 'http://www.w3.org/2000/svg';

// Ordem fixa das categorias: define a cor de cada uma (a cor acompanha a
// categoria, nunca a posição no ranking)
const CATEGORIAS_GRAFICO = ['Alimentação', 'Transporte', 'Moradia', 'Lazer', 'Saúde', 'Salário', 'Outros'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const COR_RECEITA = 'var(--grafico-receita)';
const COR_DESPESA = 'var(--grafico-despesa)';

const formatoMoedaGrafico = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatoDecimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatoCompacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const formatoPercentual = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const formatoMesAno = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

let transacoesGraficos = [];
let periodoGraficos = { inicio: null, fim: null };
let graficosPreparados = false;
const formaEscolhida = { categorias: 'barras', meses: 'colunas' };

// ---------- Utilitários ----------

// Cria um elemento SVG com os atributos informados
function criarSvg(tag, atributos) {
  const elemento = document.createElementNS(SVG_NS, tag);
  Object.keys(atributos || {}).forEach(function (nome) {
    elemento.setAttribute(nome, atributos[nome]);
  });
  return elemento;
}

function criarTexto(x, y, texto, classe, ancora) {
  const elemento = criarSvg('text', {
    x: x,
    y: y,
    class: classe,
    'text-anchor': ancora || 'start',
    'dominant-baseline': 'central'
  });
  elemento.textContent = texto;
  return elemento;
}

function corDaCategoria(categoria) {
  const posicao = CATEGORIAS_GRAFICO.indexOf(categoria);
  return `var(--grafico-cat-${posicao >= 0 ? posicao + 1 : CATEGORIAS_GRAFICO.length})`;
}

function pintar(elemento, cor) {
  elemento.style.setProperty('--cor', cor);
  return elemento;
}

function mensagemVazia(texto) {
  const paragrafo = document.createElement('p');
  paragrafo.className = 'grafico-vazio';
  paragrafo.textContent = texto;
  return paragrafo;
}

// Escolhe um topo "redondo" para o eixo (ex.: máximo 1.234 -> topo 1.500)
function escalaRedonda(maximo, divisoes) {
  if (maximo <= 0) return { topo: 100, passo: 25 };
  const bruto = maximo / divisoes;
  const potencia = Math.pow(10, Math.floor(Math.log10(bruto)));
  const fracao = bruto / potencia;
  let base = 10;
  if (fracao <= 1) base = 1;
  else if (fracao <= 2) base = 2;
  else if (fracao <= 2.5) base = 2.5;
  else if (fracao <= 5) base = 5;
  const passo = base * potencia;
  return { passo: passo, topo: Math.ceil(maximo / passo) * passo };
}

// Barra horizontal: reta na linha de base (esquerda), arredondada na ponta
function caminhoBarra(x, y, comprimento, espessura, raio) {
  const r = Math.min(raio, comprimento, espessura / 2);
  const fim = x + comprimento;
  return `M${x},${y} H${fim - r} A${r},${r} 0 0 1 ${fim},${y + r} ` +
    `V${y + espessura - r} A${r},${r} 0 0 1 ${fim - r},${y + espessura} H${x} Z`;
}

// Coluna vertical: reta na linha de base (embaixo), arredondada no topo
function caminhoColuna(x, base, largura, altura, raio) {
  const r = Math.min(raio, altura, largura / 2);
  const topo = base - altura;
  return `M${x},${base} V${topo + r} A${r},${r} 0 0 1 ${x + r},${topo} ` +
    `H${x + largura - r} A${r},${r} 0 0 1 ${x + largura},${topo + r} V${base} Z`;
}

// Fatia de rosca entre dois ângulos (em radianos, sentido horário)
function caminhoFatia(cx, cy, raioExterno, raioInterno, inicio, fim) {
  const final = Math.min(fim, inicio + Math.PI * 2 - 0.0001);
  const arcoGrande = final - inicio > Math.PI ? 1 : 0;
  const ponto = function (raio, angulo) {
    return `${cx + raio * Math.cos(angulo)},${cy + raio * Math.sin(angulo)}`;
  };
  return `M${ponto(raioExterno, inicio)} ` +
    `A${raioExterno},${raioExterno} 0 ${arcoGrande} 1 ${ponto(raioExterno, final)} ` +
    `L${ponto(raioInterno, final)} ` +
    `A${raioInterno},${raioInterno} 0 ${arcoGrande} 0 ${ponto(raioInterno, inicio)} Z`;
}

// ---------- Dados ----------

function somarDespesasPorCategoria(transacoes) {
  const totais = {};
  transacoes.forEach(function (transacao) {
    if (transacao.tipo !== 'despesa') return;
    totais[transacao.categoria] = (totais[transacao.categoria] || 0) + transacao.valor;
  });

  const total = Object.values(totais).reduce(function (soma, valor) { return soma + valor; }, 0);

  return Object.keys(totais)
    .map(function (categoria) {
      return { categoria: categoria, valor: totais[categoria], parte: totais[categoria] / total };
    })
    .sort(function (a, b) { return b.valor - a.valor; });
}

// Monta a lista de meses do período (do mês inicial ao final) e soma
// as receitas e despesas de cada um
function somarPorMes(transacoes, periodo) {
  const fim = periodo.fim || hoje();
  // "Todo o período": começa no mês da transação mais antiga
  const inicio = periodo.inicio || transacoes.reduce(function (maisAntiga, transacao) {
    return transacao.data < maisAntiga ? transacao.data : maisAntiga;
  }, fim);

  const [anoInicio, mesInicio] = inicio.split('-').map(Number);
  const [anoFim, mesFim] = fim.split('-').map(Number);
  const variosAnos = anoInicio !== anoFim;
  const ultimoMes = new Date(anoFim, mesFim - 1, 1);
  const meses = [];

  for (let data = new Date(anoInicio, mesInicio - 1, 1); data <= ultimoMes; data = new Date(data.getFullYear(), data.getMonth() + 1, 1)) {
    const curto = MESES_CURTOS[data.getMonth()];
    const ano = String(data.getFullYear()).slice(2);
    meses.push({
      chave: `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}`,
      rotulo: variosAnos ? `${curto}/${ano}` : curto,
      rotuloTabela: `${curto}/${ano}`,
      nomeCompleto: formatoMesAno.format(data),
      receitas: 0,
      despesas: 0
    });
  }

  transacoes.forEach(function (transacao) {
    const mes = meses.find(function (m) { return transacao.data.startsWith(m.chave); });
    if (!mes) return;
    if (transacao.tipo === 'receita') mes.receitas += transacao.valor;
    else mes.despesas += transacao.valor;
  });

  return meses;
}

// ---------- Dica (tooltip) ----------

function mostrarDica(area, titulo, linhas, x, y) {
  let dica = area.querySelector('.grafico-dica');
  if (!dica) {
    dica = document.createElement('div');
    dica.className = 'grafico-dica';
    area.appendChild(dica);
  }

  const cabecalho = document.createElement('p');
  cabecalho.className = 'dica-titulo';
  cabecalho.textContent = titulo;
  dica.replaceChildren(cabecalho);

  // O valor vem em destaque; o nome da série vem depois, mais suave
  linhas.forEach(function (linha) {
    const item = document.createElement('p');
    item.className = 'dica-linha';
    if (linha.cor) {
      item.appendChild(pintar(Object.assign(document.createElement('span'), { className: 'dica-chave' }), linha.cor));
    }
    const valor = document.createElement('strong');
    valor.textContent = linha.valor;
    const rotulo = document.createElement('span');
    rotulo.textContent = linha.rotulo;
    item.append(valor, rotulo);
    dica.appendChild(item);
  });

  dica.hidden = false;

  // Posiciona acima do ponto sem sair da área do gráfico
  const esquerda = Math.min(Math.max(x - dica.offsetWidth / 2, 0), area.clientWidth - dica.offsetWidth);
  const acima = y - dica.offsetHeight - 12;
  dica.style.left = `${esquerda}px`;
  dica.style.top = `${acima < 0 ? y + 16 : acima}px`;
}

function esconderDica(area) {
  const dica = area.querySelector('.grafico-dica');
  if (dica) dica.hidden = true;
}

// Liga mouse, toque e teclado (Tab) a um elemento do gráfico
function ligarDica(alvo, area, info) {
  const descricao = [info.titulo].concat(info.linhas.map(function (linha) {
    return `${linha.rotulo}: ${linha.valor}`;
  })).join(', ');

  alvo.setAttribute('tabindex', '0');
  alvo.setAttribute('role', 'img');
  alvo.setAttribute('aria-label', descricao);
  alvo.classList.add('grafico-interativo');

  function ativar(x, y) {
    if (info.aoAtivar) info.aoAtivar();
    mostrarDica(area, info.titulo, info.linhas, x, y);
  }

  function desativar() {
    if (info.aoDesativar) info.aoDesativar();
    esconderDica(area);
  }

  alvo.addEventListener('pointermove', function (evento) {
    const caixa = area.getBoundingClientRect();
    ativar(evento.clientX - caixa.left, evento.clientY - caixa.top);
  });
  alvo.addEventListener('pointerleave', desativar);

  alvo.addEventListener('focus', function () {
    const caixaArea = area.getBoundingClientRect();
    const caixa = alvo.getBoundingClientRect();
    ativar(caixa.left - caixaArea.left + caixa.width / 2, caixa.top - caixaArea.top);
  });
  alvo.addEventListener('blur', desativar);
}

// ---------- Despesas por categoria ----------

function desenharBarras(area, dados) {
  const largura = area.clientWidth;
  const compacto = largura < 380; // no celular, o nome vai acima da barra
  const alturaLinha = compacto ? 52 : 40;
  const espessura = 20;
  const larguraRotulo = compacto ? 0 : Math.min(130, Math.max(104, largura * 0.26));
  const espacoValor = 96;
  const comprimentoMaximo = Math.max(largura - larguraRotulo - espacoValor, 40);
  const maior = dados[0].valor;
  const altura = dados.length * alturaLinha;

  const svg = criarSvg('svg', {
    width: largura,
    height: altura,
    viewBox: `0 0 ${largura} ${altura}`,
    role: 'group',
    'aria-label': 'Gráfico de barras das despesas por categoria'
  });

  dados.forEach(function (item, indice) {
    const topoLinha = indice * alturaLinha;
    const yBarra = compacto ? topoLinha + 26 : topoLinha + (alturaLinha - espessura) / 2;
    const comprimento = Math.max((item.valor / maior) * comprimentoMaximo, 2);
    const grupo = criarSvg('g', {});

    const destaque = criarSvg('rect', {
      x: 0, y: topoLinha, width: largura, height: alturaLinha, rx: 6, class: 'grafico-destaque'
    });
    const barra = pintar(criarSvg('path', {
      d: caminhoBarra(larguraRotulo, yBarra, comprimento, espessura, 4),
      class: 'grafico-marca'
    }), COR_DESPESA);

    const nome = compacto
      ? criarTexto(0, topoLinha + 13, item.categoria, 'grafico-texto grafico-nome')
      : criarTexto(larguraRotulo - 12, yBarra + espessura / 2, item.categoria, 'grafico-texto grafico-nome', 'end');
    const valor = criarTexto(larguraRotulo + comprimento + 8, yBarra + espessura / 2,
      formatoMoedaGrafico.format(item.valor), 'grafico-texto grafico-valor');

    // Área de toque: a linha inteira, por cima de tudo
    const alvo = criarSvg('rect', { x: 0, y: topoLinha, width: largura, height: alturaLinha, class: 'grafico-faixa' });

    grupo.append(destaque, barra, nome, valor, alvo);
    svg.appendChild(grupo);

    ligarDica(alvo, area, {
      titulo: item.categoria,
      linhas: [{ cor: COR_DESPESA, valor: formatoMoedaGrafico.format(item.valor), rotulo: `${formatoPercentual.format(item.parte)} das despesas` }],
      aoAtivar: function () { grupo.classList.add('ativo'); },
      aoDesativar: function () { grupo.classList.remove('ativo'); }
    });
  });

  // Linha de base das barras
  svg.insertBefore(criarSvg('line', {
    x1: larguraRotulo + 0.5, y1: 0, x2: larguraRotulo + 0.5, y2: altura, class: 'grafico-eixo'
  }), svg.firstChild);

  area.replaceChildren(svg);
}

function desenharPizza(area, dados) {
  const largura = area.clientWidth;
  const tamanho = Math.min(220, Math.max(180, largura * 0.42));
  const centro = tamanho / 2;
  const raioExterno = centro;
  const raioInterno = raioExterno * 0.62;
  const total = dados.reduce(function (soma, item) { return soma + item.valor; }, 0);

  // Fatias e legenda na ordem fixa das categorias
  const ordenados = dados.slice().sort(function (a, b) {
    return CATEGORIAS_GRAFICO.indexOf(a.categoria) - CATEGORIAS_GRAFICO.indexOf(b.categoria);
  });

  const svg = criarSvg('svg', {
    width: tamanho,
    height: tamanho,
    viewBox: `0 0 ${tamanho} ${tamanho}`,
    role: 'group',
    'aria-label': 'Gráfico de pizza das despesas por categoria'
  });

  let angulo = -Math.PI / 2; // começa no topo
  ordenados.forEach(function (item) {
    const fim = angulo + item.parte * Math.PI * 2;
    const fatia = pintar(criarSvg('path', {
      d: caminhoFatia(centro, centro, raioExterno, raioInterno, angulo, fim),
      class: 'grafico-marca grafico-fatia'
    }), corDaCategoria(item.categoria));
    svg.appendChild(fatia);

    ligarDica(fatia, area, {
      titulo: item.categoria,
      linhas: [{ cor: corDaCategoria(item.categoria), valor: formatoMoedaGrafico.format(item.valor), rotulo: `${formatoPercentual.format(item.parte)} das despesas` }]
    });
    angulo = fim;
  });

  // Total no centro da rosca
  svg.append(
    criarTexto(centro, centro - 11, 'Total', 'grafico-texto', 'middle'),
    criarTexto(centro, centro + 10, formatoMoedaGrafico.format(total), 'grafico-total', 'middle')
  );

  // Legenda: cor + nome + valor e porcentagem
  const legenda = document.createElement('ul');
  legenda.className = 'grafico-legenda legenda-pizza';
  ordenados.forEach(function (item) {
    const linha = document.createElement('li');
    const amostra = pintar(Object.assign(document.createElement('span'), { className: 'amostra' }), corDaCategoria(item.categoria));
    const nome = Object.assign(document.createElement('span'), { className: 'legenda-nome', textContent: item.categoria });
    const valor = Object.assign(document.createElement('span'), {
      className: 'legenda-valor',
      textContent: `${formatoMoedaGrafico.format(item.valor)} · ${formatoPercentual.format(item.parte)}`
    });
    linha.append(amostra, nome, valor);
    legenda.appendChild(linha);
  });

  const conteudo = document.createElement('div');
  conteudo.className = 'grafico-pizza';
  conteudo.append(svg, legenda);
  area.replaceChildren(conteudo);
}

function desenharTabelaCategorias(area, dados) {
  const total = dados.reduce(function (soma, item) { return soma + item.valor; }, 0);
  const linhas = dados.map(function (item) {
    return [item.categoria, formatoDecimal.format(item.valor), formatoPercentual.format(item.parte)];
  });
  area.replaceChildren(montarTabela(
    'Despesas por categoria',
    ['Categoria', 'Valor (R$)', '%'],
    linhas,
    ['Total', formatoDecimal.format(total), formatoPercentual.format(1)]
  ));
}

// ---------- Receitas x despesas por mês ----------

function desenharMeses(area, meses, forma) {
  const largura = area.clientWidth;
  const altura = 240; // inclui a faixa dos nomes dos meses
  const margem = { topo: 12, direita: 8, base: 28, esquerda: 52 };
  const larguraPlot = largura - margem.esquerda - margem.direita;
  const alturaPlot = altura - margem.topo - margem.base;
  const linhaBase = margem.topo + alturaPlot;
  const maior = Math.max.apply(null, meses.map(function (m) { return Math.max(m.receitas, m.despesas); }));
  const escala = escalaRedonda(maior, 4);
  const faixa = larguraPlot / meses.length;
  const yDoValor = function (valor) { return linhaBase - (valor / escala.topo) * alturaPlot; };
  const centroDoMes = function (indice) { return margem.esquerda + indice * faixa + faixa / 2; };

  const svg = criarSvg('svg', {
    width: largura,
    height: altura,
    viewBox: `0 0 ${largura} ${altura}`,
    role: 'group',
    'aria-label': `Gráfico de ${forma} das receitas e despesas por mês`
  });

  // Grade horizontal e valores do eixo (ex.: 0, 500, 1 mil)
  for (let valor = 0; valor <= escala.topo + 0.001; valor += escala.passo) {
    const y = Math.round(yDoValor(valor)) + 0.5;
    svg.append(
      criarSvg('line', { x1: margem.esquerda, y1: y, x2: largura - margem.direita, y2: y, class: valor === 0 ? 'grafico-eixo' : 'grafico-grade' }),
      criarTexto(margem.esquerda - 8, y, formatoCompacto.format(valor), 'grafico-texto grafico-numero', 'end')
    );
  }

  // Fundo que destaca o mês sob o mouse
  const destaques = meses.map(function (mes, indice) {
    const destaque = criarSvg('rect', {
      x: margem.esquerda + indice * faixa, y: margem.topo, width: faixa, height: alturaPlot, rx: 6, class: 'grafico-destaque'
    });
    svg.insertBefore(destaque, svg.firstChild);
    return destaque;
  });

  let mira = null; // só existe no gráfico de linhas

  if (forma === 'colunas') {
    const larguraColuna = Math.min(24, Math.max((faixa * 0.7 - 2) / 2, 1.5));
    meses.forEach(function (mes, indice) {
      const centro = centroDoMes(indice);
      // 2px de espaço entre a coluna de receita e a de despesa
      if (mes.receitas > 0) {
        svg.appendChild(pintar(criarSvg('path', {
          d: caminhoColuna(centro - larguraColuna - 1, linhaBase, larguraColuna, linhaBase - yDoValor(mes.receitas), 4),
          class: 'grafico-marca'
        }), COR_RECEITA));
      }
      if (mes.despesas > 0) {
        svg.appendChild(pintar(criarSvg('path', {
          d: caminhoColuna(centro + 1, linhaBase, larguraColuna, linhaBase - yDoValor(mes.despesas), 4),
          class: 'grafico-marca'
        }), COR_DESPESA));
      }
    });
  } else {
    // Linha vertical que acompanha o mês sob o mouse
    mira = criarSvg('line', { y1: margem.topo, y2: linhaBase, class: 'grafico-mira' });
    svg.appendChild(mira);

    [['receitas', COR_RECEITA], ['despesas', COR_DESPESA]].forEach(function (serie) {
      const pontos = meses.map(function (mes, indice) { return [centroDoMes(indice), yDoValor(mes[serie[0]])]; });
      svg.appendChild(pintar(criarSvg('path', {
        d: 'M' + pontos.map(function (p) { return p.join(','); }).join(' L'),
        class: 'grafico-linha'
      }), serie[1]));
      pontos.forEach(function (p) {
        svg.appendChild(pintar(criarSvg('circle', { cx: p[0], cy: p[1], r: 4, class: 'grafico-ponto' }), serie[1]));
      });
    });
  }

  // Com muitos meses, mostra só alguns nomes no eixo para não encavalar
  const espacoPorRotulo = meses[0].rotulo.length > 3 ? 46 : 32;
  const pularRotulos = Math.max(1, Math.ceil(espacoPorRotulo / faixa));

  // Nome dos meses + área de toque de cada mês (por cima de tudo)
  meses.forEach(function (mes, indice) {
    const centro = centroDoMes(indice);
    if (indice % pularRotulos === 0) {
      svg.appendChild(criarTexto(centro, altura - 12, mes.rotulo, 'grafico-texto', 'middle'));
    }

    const alvo = criarSvg('rect', {
      x: margem.esquerda + indice * faixa, y: margem.topo, width: faixa, height: alturaPlot + margem.base, class: 'grafico-faixa'
    });
    svg.appendChild(alvo);

    ligarDica(alvo, area, {
      titulo: mes.nomeCompleto,
      linhas: [
        { cor: COR_RECEITA, valor: formatoMoedaGrafico.format(mes.receitas), rotulo: 'receitas' },
        { cor: COR_DESPESA, valor: formatoMoedaGrafico.format(mes.despesas), rotulo: 'despesas' },
        { valor: formatoMoedaGrafico.format(mes.receitas - mes.despesas), rotulo: 'saldo' }
      ],
      aoAtivar: function () {
        destaques[indice].classList.add('ativo');
        if (mira) {
          mira.setAttribute('x1', centro);
          mira.setAttribute('x2', centro);
          mira.classList.add('ativo');
        }
      },
      aoDesativar: function () {
        destaques[indice].classList.remove('ativo');
        if (mira) mira.classList.remove('ativo');
      }
    });
  });

  // Legenda: quadrado para colunas, traço para linhas
  const legenda = document.createElement('ul');
  legenda.className = 'grafico-legenda';
  [['Receitas', COR_RECEITA], ['Despesas', COR_DESPESA]].forEach(function (serie) {
    const item = document.createElement('li');
    const amostra = pintar(Object.assign(document.createElement('span'), {
      className: forma === 'linhas' ? 'amostra amostra-linha' : 'amostra'
    }), serie[1]);
    item.append(amostra, document.createTextNode(serie[0]));
    legenda.appendChild(item);
  });

  area.replaceChildren(legenda, svg);
}

function desenharTabelaMeses(area, meses) {
  const linhas = meses.map(function (mes) {
    return [
      mes.rotuloTabela,
      formatoDecimal.format(mes.receitas),
      formatoDecimal.format(mes.despesas),
      formatoDecimal.format(mes.receitas - mes.despesas)
    ];
  });
  area.replaceChildren(montarTabela(
    'Receitas e despesas por mês no período, em reais',
    ['Mês', 'Receitas (R$)', 'Despesas (R$)', 'Saldo (R$)'],
    linhas
  ));
}

// Tabela simples: a primeira coluna é texto, as demais são números
function montarTabela(titulo, cabecalhos, linhas, rodape) {
  const tabela = document.createElement('table');
  tabela.className = 'tabela-grafico';

  const legenda = document.createElement('caption');
  legenda.className = 'visualmente-oculto';
  legenda.textContent = titulo;
  tabela.appendChild(legenda);

  const criarLinha = function (celulas, tagCelula) {
    const linha = document.createElement('tr');
    celulas.forEach(function (texto, indice) {
      const celula = document.createElement(indice === 0 && tagCelula === 'td' ? 'th' : tagCelula);
      if (celula.tagName === 'TH') celula.scope = tagCelula === 'th' ? 'col' : 'row';
      if (indice > 0) celula.className = 'numero';
      celula.textContent = texto;
      linha.appendChild(celula);
    });
    return linha;
  };

  tabela.appendChild(document.createElement('thead')).appendChild(criarLinha(cabecalhos, 'th'));
  const corpo = tabela.appendChild(document.createElement('tbody'));
  linhas.forEach(function (linha) { corpo.appendChild(criarLinha(linha, 'td')); });
  if (rodape) tabela.appendChild(document.createElement('tfoot')).appendChild(criarLinha(rodape, 'td'));

  const container = document.createElement('div');
  container.className = 'tabela-container';
  container.appendChild(tabela);
  return container;
}

// ---------- Desenho, seletores e redimensionamento ----------

function desenharGraficoCategorias() {
  const area = document.getElementById('grafico-categorias');
  if (!area) return;

  const dados = somarDespesasPorCategoria(transacoesGraficos);
  if (dados.length === 0) {
    area.replaceChildren(mensagemVazia('Nenhuma despesa neste período.'));
    return;
  }

  if (formaEscolhida.categorias === 'pizza') desenharPizza(area, dados);
  else if (formaEscolhida.categorias === 'tabela') desenharTabelaCategorias(area, dados);
  else desenharBarras(area, dados);
}

function desenharGraficoMeses() {
  const area = document.getElementById('grafico-meses');
  if (!area) return;

  const meses = somarPorMes(transacoesGraficos, periodoGraficos);

  // Subtítulo do cartão: "Novembro de 2026" ou "De jan/26 a nov/26"
  const subtitulo = document.getElementById('subtitulo-grafico-meses');
  if (subtitulo) {
    const nomeUnico = meses[0].nomeCompleto;
    subtitulo.textContent = meses.length === 1
      ? nomeUnico.charAt(0).toUpperCase() + nomeUnico.slice(1)
      : `De ${meses[0].rotuloTabela} a ${meses[meses.length - 1].rotuloTabela}`;
  }

  const temMovimento = meses.some(function (mes) { return mes.receitas > 0 || mes.despesas > 0; });
  if (!temMovimento) {
    area.replaceChildren(mensagemVazia('Nenhuma movimentação neste período.'));
    return;
  }

  if (formaEscolhida.meses === 'tabela') desenharTabelaMeses(area, meses);
  else desenharMeses(area, meses, formaEscolhida.meses);
}

function desenharGrafico(nome) {
  if (nome === 'categorias') desenharGraficoCategorias();
  else desenharGraficoMeses();
}

// Botões "Barras / Pizza / Tabela" e "Colunas / Linhas / Tabela"
function prepararSeletores() {
  document.querySelectorAll('.seletor-grafico').forEach(function (grupo) {
    const nome = grupo.dataset.grafico;
    const botoes = Array.from(grupo.querySelectorAll('button'));
    const formasValidas = botoes.map(function (botao) { return botao.dataset.forma; });

    // Lembra a última escolha neste navegador
    try {
      const salva = localStorage.getItem(`controleFinanceiro.grafico.${nome}`);
      if (formasValidas.includes(salva)) formaEscolhida[nome] = salva;
    } catch (erro) { /* sem localStorage: usa o padrão */ }

    botoes.forEach(function (botao) {
      botao.setAttribute('aria-pressed', String(botao.dataset.forma === formaEscolhida[nome]));
      botao.addEventListener('click', function () {
        formaEscolhida[nome] = botao.dataset.forma;
        botoes.forEach(function (outro) { outro.setAttribute('aria-pressed', String(outro === botao)); });
        try {
          localStorage.setItem(`controleFinanceiro.grafico.${nome}`, botao.dataset.forma);
        } catch (erro) { /* ignora */ }
        desenharGrafico(nome);
      });
    });
  });
}

// Redesenha quando a largura da área muda (ao arrastar a janela, girar o celular...)
function observarTamanho() {
  if (!('ResizeObserver' in window)) {
    window.addEventListener('resize', function () {
      desenharGraficoCategorias();
      desenharGraficoMeses();
    });
    return;
  }

  const larguras = new Map();
  const observador = new ResizeObserver(function (entradas) {
    entradas.forEach(function (entrada) {
      const largura = Math.round(entrada.contentRect.width);
      if (larguras.get(entrada.target) === largura) return;
      larguras.set(entrada.target, largura);
      requestAnimationFrame(function () {
        desenharGrafico(entrada.target.id === 'grafico-categorias' ? 'categorias' : 'meses');
      });
    });
  });

  document.querySelectorAll('.grafico-area').forEach(function (area) { observador.observe(area); });
}

// Ponto de entrada: chamado pelo js/script.js com as transações do período
function iniciarGraficos(transacoes, periodo) {
  transacoesGraficos = transacoes;
  periodoGraficos = periodo || { inicio: null, fim: null };
  if (!graficosPreparados) {
    prepararSeletores();
    observarTamanho();
    graficosPreparados = true;
  }
  desenharGraficoCategorias();
  desenharGraficoMeses();
}
