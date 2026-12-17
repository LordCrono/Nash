import Foundation

/// Correção automática PT local (sem rede, sem gasto).
/// Fontes: dicionário PT→EN + gírias Nash + palavras comuns +
/// vocabulário salvo pelo dono. Só corrige sozinho (ao espaço)
/// quando a confiança é alta; o resto vira sugestão tocável.
public enum AutocorrectPT {

    /// Erros/abreviações frequentes → forma correta.
    /// ATENÇÃO: construído com uniquingKeysWith — chave duplicada
    /// num literal [String:String] é crash fatal em Swift
    /// ("Dictionary literal contains duplicate keys") e derruba
    /// a extensão do teclado. Assim, amostra nova repetida
    /// nunca mais fecha o teclado; vale a primeira forma.
    static let corrections: [String: String] = Dictionary(
        [
        ("nao", "não"), ("voce", "você"), ("voces", "vocês"),
        ("tambem", "também"), ("ja", "já"), ("so", "só"),
        ("la", "lá"), ("ca", "cá"), ("ate", "até"),
        ("apos", "após"), ("alem", "além"), ("entao", "então"),
        ("assim", "assim"), ("mais", "mais"), ("muito", "muito"),
        ("concerteza", "com certeza"), ("derepente", "de repente"), ("porisso", "por isso"),
        ("seje", "seja"), ("esteje", "esteja"), ("menas", "menos"),
        ("atravez", "através"), ("excessao", "exceção"), ("nescessario", "necessário"),
        ("necessario", "necessário"), ("importante", "importante"), ("amanha", "amanhã"),
        ("manha", "manhã"), ("coracao", "coração"), ("musica", "música"),
        ("historia", "história"), ("familia", "família"), ("dinhero", "dinheiro"),
        ("trabaho", "trabalho"), ("mensagen", "mensagem"),
        ("imagem", "imagem"), ("viagem", "viagem"), ("comeco", "começo"),
        ("cabeca", "cabeça"), ("forca", "força"), ("graca", "graça"),
        ("praca", "praça"), ("crianca", "criança"), ("esperanca", "esperança"),
        ("mudanca", "mudança"), ("danca", "dança"), ("ingles", "inglês"),
        ("portugues", "português"), ("frances", "francês"), ("tres", "três"),
        ("mes", "mês"), ("raiz", "raiz"), ("feliz", "feliz"),
        ("vez", "vez"), ("talvez", "talvez"), ("estou", "estou"),
        ("estao", "estão"), ("sao", "são"), ("vao", "vão"),
        ("dao", "dão"), ("quer", "quer"),
        ("quero", "quero"), ("posso", "posso"), ("consigo", "consigo"),
        ("preciso", "preciso"), ("acho", "acho"), ("penso", "penso"),
        ("sinto", "sinto"), ("obrigado", "obrigado"), ("desculpa", "desculpa"),
        ("perdao", "perdão"), ("licenca", "licença"), ("atencao", "atenção"),
        ("informacao", "informação"), ("situacao", "situação"), ("problema", "problema"),
        ("sistema", "sistema"), ("programa", "programa"), ("teclado", "teclado"),
        ("traducao", "tradução"), ("frase", "frase"), ("palavra", "palavra"),
        ("texto", "texto"), ("letra", "letra"), ("iphone", "iPhone"),
        ("whatsapp", "WhatsApp"), ("instagram", "Instagram"), ("correcao", "correção"),
        ("automatixa", "automática"), ("automatica", "automática"), ("esat", "está"),
        ("xom", "com"), ("mnade", "mande"), ("amndw", "mande"),
        ("vxoe", "você"), ("gwmini", "Gemini"), ("gemini", "Gemini"),
        ("nash", "Nash"), ("twstw", "teste"), ("localizd", "localize"),
        ("qeu", "que"), ("fosss", "fosse"), ("escrevenod", "escrevendo"),
        ("favlr", "favor"), ("imgens", "imagens"), ("adiocione", "adicione"),
        ("prs", "para"), ("teclao", "teclado"), ("rolagen", "rolagem"),
        ("traducoes", "traduções"), ("impressao", "impressão"), ("dificil", "difícil"),
        ("facil", "fácil"), ("rapido", "rápido"),
        ("wncontrei", "encontrei"), ("sujestoes", "sugestões"), ("sujestao", "sugestão"),
        ("correcwos", "correções"), ("correcwo", "correção"), ("acontceem", "acontecem"),
        ("acontecem", "acontecem"), ("imposisvel", "impossível"), ("impossivel", "impossível"),
        ("peonucnia", "pronúncia"), ("pronuncia", "pronúncia"), ("simbolos", "símbolos"),
        ("simbolo", "símbolo"), ("poucas", "poucas"), ("quase", "quase"),
        ("nunca", "nunca"), ("inserimos", "inserimos"), ("ouvir", "ouvir"), ("od", "do"), ("ds", "das"),
        ("plwo", "pelo"), ("sme", "sem"),
        // Sem acento inequívocos (não são outra palavra): o dono
        // digitou "porem" e ficou — mapa explícito corrige,
        // sem afrouxar a conservadora p/ ambíguas (esta/forca).
        ("porem", "porém"), ("ninguem", "ninguém"), ("alguem", "alguém"),
        ("atraves", "através"), ("mao", "mão"), ("pao", "pão"),
        ("chao", "chão"), ("irmao", "irmão"), ("irma", "irmã"),
        ("mae", "mãe"), ("otimo", "ótimo"), ("ultimo", "último"),
        ("proximo", "próximo"), ("possivel", "possível"),
        ("aniversario", "aniversário"), ("video", "vídeo"),
        ("audio", "áudio"), ("numero", "número"), ("pagina", "página"),
        ("codigo", "código"), ("tambem", "também"),
        // Amostras reais do dono (2026-12-16/17): curta com
        // transposição e longa com 2 erros não passavam na
        // conservadora — mapa explícito garante.
        ("noa", "não"), ("edta", "está"), ("esat", "está"),
        ("desoragnizado", "desorganizado"), ("defwito", "defeito"),
        ("peoblmeas", "problemas"), ("portigies", "português"),
        ("portigues", "português"), ("bugado", "bugado"),
        ],
        uniquingKeysWith: { first, _ in first })

    /// Formas sem acento que TAMBÉM são palavra válida (forca =
    /// forca de enforcar, pais = pais, duvida = ele duvida...).
    /// Correção conservadora (decisão GPT, 2026-12-16): nunca
    /// trocam sozinhas — a forma acentuada aparece só como
    /// sugestão tocável.
    static let ambiguousAccentForms: Set<String> = [
        "forca", "pais", "sabia", "publica", "publico",
        "pratica", "pratico", "fabrica", "duvida", "critica",
        "analise", "inicio", "termino", "calculo", "anuncio",
        "medico", "musico", "tecnico",
    ]

    /// Abreviações: aparecem como sugestão, nunca trocam sozinhas.
    static let expansions: [String: String] = Dictionary(
        [
        ("tbm", "também"), ("pq", "porque"), ("hj", "hoje"),
        ("obg", "obrigado"), ("vlw", "valeu"), ("ta", "tá"),
        ("to", "tô"), ("pra", "para"), ("pro", "para o"),
        ("q", "que"), ("eh", "é"), ("ai", "aí"),
        ("ne", "né"), ("vc", "você"), ("vcs", "vocês"),
        ("msg", "mensagem"), ("blz", "beleza"), ("flw", "falou"),
        ("tmj", "tamo junto"),
        ],
        uniquingKeysWith: { first, _ in first })

    /// Palavras comuns PT (formas frequentes) além do dicionário.
    static let common: [String] = [
        "eu","tu","ele","ela","nós","vocês","eles","elas","me","te","se","nos",
        "meu","minha","meus","minhas","teu","tua","seu","sua","seus","suas",
        "nosso","nossa","este","esta","esse","essa","aquele","aquela","isto",
        "isso","aquilo","quem","qual","quais","quanto","quanta","quantos",
        "onde","quando","como","porque","porquê","para","por","pelo","pela",
        "com","sem","sobre","entre","até","desde","contra","durante",
        "sou","é","somos","são","era","foi","foram","ser","sendo","sido",
        "estou","está","estamos","estão","estava","esteve","estar","estando",
        "tenho","tem","temos","têm","tinha","teve","ter","tendo","tido",
        "vou","vai","vamos","vão","ia","foi","ir","indo","ido",
        "faço","faz","fazemos","fazem","fazia","fez","fazer","fazendo","feito",
        "digo","diz","dizemos","dizem","dizia","disse","dizer","dizendo",
        "quero","quer","queremos","querem","queria","quis","querer",
        "posso","pode","podemos","podem","podia","pôde","poder",
        "sei","sabe","sabemos","sabem","sabia","soube","saber",
        "vejo","vê","vemos","veem","via","viu","ver","vendo","visto",
        "venho","vem","vimos","vêm","vinha","veio","vir","vindo",
        "dou","dá","damos","dão","dava","deu","dar","dando","dado",
        "falo","fala","falamos","falam","falava","falou","falar","falando",
        "acho","acha","achamos","acham","achava","achou","achar",
        "penso","pensa","pensamos","pensam","pensava","pensou","pensar",
        "sinto","sente","sentimos","sentem","sentia","sentiu","sentir",
        "preciso","precisa","precisamos","precisam","precisava","precisar",
        "gosto","gosta","gostamos","gostam","gostava","gostou","gostar",
        "amo","ama","amamos","amam","amava","amou","amar","amando",
        "vivo","vive","vivemos","vivem","vivia","viveu","viver","vivendo",
        "moro","mora","moramos","moram","morava","morou","morar",
        "trabalho","trabalha","trabalhamos","trabalham","trabalhou","trabalhar",
        "chego","chega","chegamos","chegam","chegava","chegou","chegar",
        "saio","sai","saímos","saem","saía","saiu","sair","saindo",
        "entro","entra","entramos","entram","entrava","entrou","entrar",
        "compro","compra","compramos","compram","comprou","comprar",
        "vendo","vende","vendemos","vendem","vendeu","vender",
        "pago","paga","pagamos","pagam","pagou","pagar","pagando",
        "ganho","ganha","ganhamos","ganham","ganhou","ganhar",
        "perco","perde","perdemos","perdem","perdeu","perder",
        "olho","olha","olhamos","olham","olhava","olhou","olhar",
        "ouço","ouve","ouvimos","ouvem","ouvia","ouviu","ouvir",
        "escrevo","escreve","escrevemos","escrevem","escreveu","escrever",
        "leio","lê","lemos","leem","lia","leu","ler","lendo",
        "estudo","estuda","estudamos","estudam","estudou","estudar",
        "aprendo","aprende","aprendemos","aprendem","aprendeu","aprender",
        "canto","canta","cantamos","cantam","cantou","cantar","cantando",
        "danço","dança","dançamos","dançam","dançou","dançar",
        "toco","toca","tocamos","tocam","tocou","tocar","tocando",
        "corro","corre","corremos","correm","correu","correr","correndo",
        "ando","anda","andamos","andam","andou","andar","andando",
        "fico","fica","ficamos","ficam","ficava","ficou","ficar","ficando",
        "deixo","deixa","deixamos","deixam","deixou","deixar",
        "levo","leva","levamos","levam","levou","levar","levando",
        "trago","traz","trazemos","trazem","trouxe","trazer",
        "ponho","põe","pomos","põem","punha","pôs","pôr",
        "começo","começa","começamos","começam","começou","começar",
        "termino","termina","terminamos","terminam","terminou","terminar",
        "ajudo","ajuda","ajudamos","ajudam","ajudou","ajudar","ajudando",
        "espero","espera","esperamos","esperam","esperou","esperar",
        "procuro","procura","procuramos","procuram","procurou","procurar",
        "encontro","encontra","encontramos","encontram","encontrou","encontrar",
        "conheço","conhece","conhecemos","conhecem","conheceu","conhecer",
        "lembro","lembra","lembramos","lembram","lembrou","lembrar",
        "esqueço","esquece","esquecemos","esquecem","esqueceu","esquecer",
        "entendo","entende","entendemos","entendem","entendeu","entender",
        "acredito","acredita","acreditamos","acreditam","acreditou","acreditar",
        "parece","parecem","parecia","pareceu","parecer",
        "acontece","acontecem","aconteceu","acontecer",
        "existe","existem","existia","existiu","existir",
        "fica","ficou","ficando","ficar","ficamos",
        "coisa","coisas","vez","vezes","hora","horas","minuto","minutos",
        "segundo","segundos","dia","dias","noite","noites","semana","semanas",
        "mês","meses","ano","anos","momento","lugar","lugares","parte","partes",
        "lado","lados","frente","trás","cima","baixo","dentro","fora","perto",
        "longe","antes","depois","agora","hoje","amanhã","ontem","sempre",
        "nunca","já","ainda","também","só","apenas","muito","pouco","mais",
        "menos","bem","mal","melhor","pior","maior","menor","grande","pequeno",
        "novo","nova","velho","velha","bom","boa","ruim","certo","certa",
        "errado","errada","verdade","mentira","certo","claro","escuro",
        "quente","frio","fria","cheio","cheia","vazio","vazia","aberto",
        "fechado","livre","preso","vivo","morto","feliz","triste","cansado",
        "cansada","pronto","pronta","sozinho","sozinha","junto","junta",
        "casa","rua","cidade","bairro","porta","janela","quarto","sala",
        "cozinha","banheiro","carro","moto","ônibus","avião","trem","barco",
        "celular","telefone","computador","internet","mensagem","foto",
        "vídeo","áudio","música","som","voz","letra","palavra","frase",
        "texto","nome","número","dinheiro","preço","conta","banco","loja",
        "mercado","escola","trabalho","emprego","empresa","chefe","cliente",
        "amigo","amiga","família","mãe","pai","irmão","irmã","filho","filha",
        "marido","esposa","namorado","namorada","gente","pessoa","pessoas",
        "homem","mulher","criança","menino","menina","senhor","senhora",
        "comida","água","café","cerveja","vinho","pão","arroz","feijão",
        "carne","frango","peixe","fruta","doce","sal","açúcar",
        "cabeça","olho","olhos","boca","mão","mãos","pé","pés","coração",
        "corpo","sangue","pele","cabelo","rosto","braço","perna","dedo",
        "amor","vida","morte","sonho","medo","força","paz","guerra",
        "alegria","tristeza","raiva","vergonha","orgulho","respeito",
        "obrigado","obrigada","desculpa","perdão","licença","favor",
        "oi","olá","tchau","valeu","beleza","firmeza","suave","tranquilo",
        "parabéns","feliz","aniversário","sorte","sucesso","vitória",
        "problema","solução","pergunta","resposta","ideia","plano","projeto",
        "história","começo","fim","final","meio","centro","ponto","linha",
    ]

    /// Vocabulário extra frequente (rua, música, dia a dia, verbos).
    static let extraCommon: [String] = [
        // Domínio do dono em frequência alta: candidata de
        // distância 2 precisa de rank real, não 9999.
        "português","problemas","desorganizado","desorganizada",
        "organizado","organizada","defeito","defeitos","bugado","bugada",
        "travado","travando","quebrado","funciona","funcionar","função",
        "funções","automático","automática","informação","informações",
        "resposta","respostas","pergunta","perguntas","chave","chaves",
        "manual","manualmente","remover","remove","queremos","cota",
        "limite","estourou","sessão","conta","contas","atualização",
        "você","tá","tô","né","aí","pra","pro","tudo","nada","gente",
        "sugestão","sugestões","correção","correções","pronúncia","símbolo","símbolos",
        "encontrei","acontecem","impossível","possível","necessário","importante",
        "diferente","igual","mesmo","mesma","outro","outra","outros","outras","todo",
        "toda","todos","todas","cada","algum","alguma","nenhum","nenhuma","qualquer",
        "muita","muitas","muitos","pouca","poucas","poucos","tanta","tanto","tantos",
        "primeiro","primeira","segundo","segunda","terceiro","último","última","próximo",
        "próxima","anterior","seguinte","principal","geral","especial","normal","comum",
        "fácil","difícil","simples","complicado","rápido","rápida","lento","lenta",
        "forte","fraco","fraca","alto","alta","baixo","baixa","longo","longa","curto",
        "curta","largo","estreito","pesado","leve","duro","mole","limpo","sujo",
        "bonito","bonita","feio","feia","jovem","idoso","rico","rica","pobre",
        "sozinho","acompanhado","ocupado","ocupada","cansado","descansado","doente",
        "saudável","triste","contente","bravo","calmo","calma","nervoso","ansioso",
        "seguro","segura","perigoso","perigosa","caro","cara","barato","barata",
        "grátis","pago","aberto","fechado","ligado","desligado","aceso","apagado",
        "quero","queria","querendo","precisando","podendo","fazendo","falando","dizendo",
        "indo","vindo","vendo","ouvindo","escrevendo","lendo","cantando","tocando",
        "trabalhando","estudando","aprendendo","ensinando","ajudando","esperando",
        "procurando","achando","pensando","sentindo","vivendo","morando","chegando",
        "saindo","entrando","comprando","vendendo","pagando","ganhando","perdendo",
        "olhando","correndo","andando","ficando","deixando","levando","trazendo",
        "começando","terminando","gravando","produzindo","mixando","masterizando",
        "gravado","gravada","produzido","mixado","masterizado","lançado","lançamento",
        "beat","beats","base","bases","pista","palco","show","shows","fã","fãs",
        "fama","sucesso","fracasso","luta","vitória","derrota","inimigo","aliado",
        "parceiro","parceira","mano","mina","cara","malandro","esperto","brabo",
        "maneiro","legal","chato","quebrada","favela","periferia","esquina","beco",
        "corrente","anel","relógio","tênis","roupa","estilo","moda","marca",
        "grau","skate","rima","rimas","verso","versos","refrão","ponte","flow",
        "métrica","punchline","freestyle","batalha","microfone","fone","caixa",
        "grave","agudo","mixagem","masterização","gravação","estúdio","produtor",
        "artista","cantor","cantora","rapper","compositor","público","clipe",
        "câmera","luz","brilho","sombra","escuridão","madrugada","amanhecer",
        "sobreviver","vencer","cair","levantar","voar","brilhar","queimar",
        "acordar","dormir","sonhar","comer","beber","cozinhar","limpar","arrumar",
        "abrir","fechar","ligar","desligar","acender","apagar","quebrar","consertar",
        "montar","desmontar","criar","apagar","salvar","enviar","receber","baixar",
        "subir","descer","parar","continuar","voltar","seguir","passar","ficar",
        "entrar","sair","chegar","partir","viajar","dirigir","pilotar","entregar",
        "receber","cobrar","vender","comprar","alugar","emprestar","devolver",
        "perguntar","responder","explicar","contar","mostrar","esconder","procurar",
        "encontrar","perder","ganhar","tentar","conseguir","precisar","dever",
        "poder","querer","saber","conhecer","lembrar","esquecer","entender",
        "acreditar","duvidar","imaginar","sonhar","planejar","decidir","escolher",
        "mudar","melhorar","piorar","crescer","diminuir","aumentar","reduzir",
        "começar","terminar","acabar","iniciar","finalizar","preparar","organizar",
        "segunda","terça","quarta","quinta","sexta","sábado","domingo","feriado",
        "janeiro","fevereiro","março","abril","maio","junho","julho","agosto",
        "setembro","outubro","novembro","dezembro","primavera","verão","outono",
        "inverno","chuva","vento","calor","frio","neve","tempestade","relâmpago",
        "bairro","avenida","rodovia","ponte","praça","parque","shopping","restaurante",
        "barbearia","salão","academia","farmácia","hospital","posto","oficina",
        "entrega","entregador","motoqueiro","motorista","passageiro","corrida",
        "aplicativo","celular","internet","senha","conta","cartão","pix","boleto",
        "salário","emprego","vaga","currículo","entrevista","contrato","documento",
        "identidade","carteira","habilitação","certidão","declaração","assinatura",
        "família","parentes","vizinho","vizinha","colega","colegas","equipe","time",
        "grupo","comunidade","igreja","escola","faculdade","curso","aula","prova",
        "nota","diploma","certificado","aprendizado","conhecimento","experiência",
        "atenção","cuidado","respeito","educação","paciência","coragem","medo",
        "vergonha","orgulho","raiva","alegria","tristeza","saudade","esperança",
        "confiança","verdade","mentira","segredo","promessa","acordo","decisão",
        "opção","escolha","chance","oportunidade","risco","perigo","proteção",
        "segurança","liberdade","justiça","direito","dever","responsabilidade",
        "teste","testes","erro","erros","humano","humana","humanos","mau","aonde",
        "bastante","bastantes","graça","mudança","três","facilidade","teclado","teclados",
        "célula","células","celular","celulares","computador","computadores","mensagem","mensagens",
        "imagem","imagens","viagem","viagens","palavra","palavras","frase","frases","letra","letras",
        "texto","textos","nome","nomes","número","números","amigo","amigos","pessoa","pessoas",
        "criança","crianças","problema","problemas","solução","soluções","pergunta","perguntas",
        "resposta","respostas","ideia","ideias","história","histórias","música","músicas",
        "publicar","testar","validar","analisar","executar","corrigir","verificar","confirmar",
        "atualizar","instalar","baixar","enviar","receber","responder","perguntar","explicar",
        "mostrar","esconder","tentar","conseguir","decidir","escolher","melhorar","continuar",
        "analise","análise","auditoria","correção","sugestão","digitação","escrita","leitura",
        "rapidamente","lentamente","realmente","geralmente","principalmente","especialmente",
        "felizmente","infelizmente","provavelmente","certamente","finalmente","atualmente",
        "recentemente","anteriormente","posteriormente","consequentemente","dificuldade","dificuldades",
        "velocidade","qualidade","quantidade","verdade","mentira","liberdade","segurança",
        "oportunidade","responsabilidade","experiência","conhecimento","aprendizado","educação",
        "entrega","entregas","entregador","entregadores","corrida","corridas","aplicativo","aplicativos",
        "salário","salários","currículo","entrevista","entrevistas","contrato","contratos",
        "documento","documentos","declaração","assinatura","certificado","diploma",
        "segunda","terça","quarta","quinta","sexta","sábado","domingo","feriado","feriados",
        "janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro",
        "outubro","novembro","dezembro","primavera","verão","outono","inverno",
        "gravar","produzir","mixar","masterizar","lançar","cantar","tocar","dançar",
        "estúdio","produtor","artista","cantor","cantora","rapper","compositor","público",
        "câmera","clipe","vídeo","áudio","microfone","fone","caixa","grave","agudo",
        "valeu","beleza","tranquilo","tranquila","firmeza","quebrada","malandro","parceiro",
        "obrigado","obrigada","desculpa","perdão","licença","favor","parabéns","aniversário",
        "chegando","saindo","entrando","comprando","vendendo","pagando","ganhando","perdendo",
        "digitando","escrevendo","falando","pensando","trabalhando","estudando","aprendendo",
        "precisando","querendo","fazendo","dizendo","indo","vindo","vendo","ouvindo",
        "melhor","pior","maior","menor","grande","pequeno","pequena","novo","nova","velho","velha",
        "bom","boa","ruim","certo","certa","errado","errada","claro","clara","escuro","escura",
        "quente","frio","fria","cheio","cheia","vazio","vazia","aberto","aberta","fechado","fechada",
        "livre","preso","presa","vivo","viva","morto","morta","feliz","triste","cansado","cansada",
        "pronto","pronta","sozinho","sozinha","junto","junta","juntos","juntas",
        "coisa","coisas","vez","vezes","hora","horas","minuto","minutos","segundo","segundos",
        "dia","dias","noite","noites","semana","semanas","mês","meses","ano","anos",
        "casa","casas","rua","ruas","cidade","cidades","bairro","bairros","porta","portas",
        "janela","janelas","quarto","quartos","sala","salas","cozinha","banheiro",
        "carro","carros","moto","motos","ônibus","avião","aviões","trem","barco",
        "dinheiro","preço","preços","conta","contas","banco","loja","lojas","mercado",
        "escola","emprego","empresa","chefe","cliente","clientes","família","mãe","pai",
        "irmão","irmã","filho","filha","marido","esposa","namorado","namorada","gente",
        "homem","mulher","menino","menina","senhor","senhora","comida","água","café",
        "cerveja","vinho","pão","arroz","feijão","carne","frango","peixe","fruta","doce",
        "cabeça","olho","olhos","boca","mão","mãos","pé","pés","coração","corpo",
        "sangue","pele","cabelo","rosto","braço","perna","dedo","amor","vida","morte",
        "sonho","medo","força","paz","guerra","alegria","tristeza","raiva","vergonha",
        "orgulho","respeito","atenção","cuidado","paciência","coragem","saudade","esperança",
        "confiança","segredo","promessa","acordo","decisão","opção","escolha","chance",
        "risco","perigo","proteção","justiça","direito","dever","operação","missão","missões",
        "mande","manda","mandam","executando","melhorando","corrigindo","testando","analisando","validando","atualizando","instalando","funcionando","acontecendo","continuando","fosse","fossem","localize","localiza","execute","executa","corrija","vesper","smoky","nash","equipe","grupo","comunidade","igreja","faculdade","curso","aula","prova","nota",
    ]

    /// Vocabulário BASE (formas reais). Candidata de correção
    /// automática só sai daqui: forma derivada inventada
    /// (fazeres, tes, pública p/ publicar) atraía palavra certa
    /// pra correção errada na simulação de escrita humana.
    static let vocabularyBase: Set<String> = {
        var v = Set(common + extraCommon)
        v.formUnion(LocalDictionary.words.keys)
        v.formUnion(LocalDictionary.slang.keys)
        for phrase in LocalDictionary.phrases.keys {
            v.formUnion(phrase.split(separator: " ").map(String.init))
        }
        return v
    }()

    static let vocabulary: Set<String> = {
        var v = vocabularyBase
        // Formas derivadas regulares: plural e feminino.
        // Servem pra reconhecer/sugerir, nunca pra corrigir sozinho.
        for w in Array(vocabularyBase) {
            if w.hasSuffix("o") { v.insert(String(w.dropLast()) + "a") }
            if w.hasSuffix("ão") { v.insert(String(w.dropLast(2)) + "ões") }
            else if w.hasSuffix("r") || w.hasSuffix("l") { v.insert(w + "es") }
            else if !w.hasSuffix("s") { v.insert(w + "s") }
        }
        return v
    }()

    /// Cache (palavra, sem acento): folded() com applyingTransform
    /// em milhares de palavras a cada tecla travava a digitação.
    /// Ordenado por frequência: quem varre pode parar cedo nos
    /// matches frequentes (prefixo de 1 letra casa centenas).
    static let foldedVocabulary: [(String, String)] =
        vocabulary.map { ($0, folded($0)) }
            .sorted { (freq($0.0), $0.0) < (freq($1.0), $1.0) }
    static let foldedBase: [(String, String)] =
        vocabularyBase.map { ($0, folded($0)) }
            .sorted { (freq($0.0), $0.0) < (freq($1.0), $1.0) }

    static let rank: [String: Int] = {
        var r: [String: Int] = [:]
        for (i, w) in (common + extraCommon).enumerated() where r[w] == nil { r[w] = i }
        return r
    }()
    static func freq(_ w: String) -> Int { rank[w] ?? 9999 }

    static func folded(_ s: String) -> String {
        s.lowercased()
            .applyingTransform(.stripDiacritics, reverse: false) ?? s.lowercased()
    }

    public static func isKnown(_ word: String, learned: Set<String> = []) -> Bool {
        let w = word.lowercased()
        return vocabulary.contains(w) || learned.contains(w)
            || corrections[w] == w
    }


    /// Bigramas PT frequentes (palavra anterior -> seguintes prováveis,
    /// em ordem). Contexto da frase manda no ranking: depois de
    /// "eu" vem verbo, depois de "muito" vem "obrigado/bem", etc.
    static let bigrams: [String: [String]] = Dictionary(
        [
        ("eu", ["quero","preciso","vou","estou","acho","sei","gosto","amo","faço","posso"]),
        ("você", ["quer","pode","vem","vai","está","sabe","precisa","consegue","acha"]),
        ("não", ["está","sei","quero","consigo","preciso","posso","vou","é","foi","tem","dá"]),
        ("ainda", ["não","está","bem","aqui","vou","quero"]),
        ("muito", ["obrigado","bem","bom","boa","feliz","cansado","importante","difícil"]),
        ("obrigado", ["por","pela","pelo","deus","senhor"]),
        ("bom", ["dia","trabalho","demais","mesmo"]),
        ("boa", ["noite","tarde","sorte","semana"]),
        ("por", ["favor","isso","aqui","ali","onde","que"]),
        ("com", ["certeza","você","isso","muito","calma","cuidado"]),
        ("de", ["repente","novo","volta","casa","graça","verdade"]),
        ("a", ["gente","noite","tarde","música","vida","casa"]),
        ("o", ["que","meu","seu","trabalho","dia","problema"]),
        ("que", ["eu","você","ele","ela","a","o","foi","é"]),
        ("para", ["você","mim","casa","trabalhar","fazer","onde"]),
        ("pra", ["você","mim","casa","trabalhar","fazer"]),
        ("vou", ["fazer","trabalhar","casa","embora","tentar","ver","mandar"]),
        ("quero", ["fazer","ver","saber","ir","trabalhar","gravar","mandar"]),
        ("preciso", ["de","fazer","ir","trabalhar","ajuda","dinheiro"]),
        ("estou", ["bem","cansado","trabalhando","indo","aqui","pronto"]),
        ("está", ["melhorando","bem","cheio","pronto","pronta","aqui","difícil","fácil"]),
        ("tá", ["bem","pronto","difícil","fácil","bom","ruim"]),
        ("foi", ["bom","ruim","difícil","fácil","embora","isso"]),
        ("é", ["isso","verdade","bom","ruim","difícil","fácil","muito","só"]),
        ("mais", ["um","uma","tarde","cedo","rápido","devagar"]),
        ("já", ["foi","estou","vou","cheguei","fiz","sei"]),
        ("ainda", ["não","estou","vou","bem","aqui"]),
        ("só", ["quero","preciso","um","uma","isso","agora"]),
        ("também", ["quero","vou","acho","estou","preciso"]),
        ("mas", ["eu","não","você","isso","agora","ainda"]),
        ("então", ["vamos","tá","beleza","eu","você"]),
        ("hoje", ["vou","estou","não","tem","foi","quero"]),
        ("amanhã", ["vou","tem","eu","a gente","cedo"]),
        ("agora", ["vou","não","estou","é","sim","eu"]),
        ("minha", ["casa","vida","família","música","mãe","letra"]),
        ("meu", ["trabalho","nome","sonho","irmão","pai","celular"]),
        ("sua", ["casa","vida","música","família","ajuda"]),
        ("seu", ["nome","trabalho","sonho","celular","número"]),
        ("essa", ["música","letra","frase","história","semana"]),
        ("esse", ["beat","som","trabalho","problema","celular"]),
        ("fazer", ["isso","um","uma","música","beat","dinheiro"]),
        ("gravar", ["música","vídeo","áudio","voz","beat"]),
        ("mandar", ["mensagem","foto","vídeo","áudio","isso"]),
        ("teste", ["do","de","agora","rápido","novo"]),
        ("teclado", ["novo","está","não","do","da"]),
        ("correção", ["automática","do","está","nova"]),
        ("sugestões", ["de","do","novas","boas"]),
        ("frase", ["inteira","nova","toda","completa"]),
        ("palavra", ["certa","errada","nova","inteira"]),
        ("tradução", ["automática","da","do","nova","inteira"]),
        ("primeira", ["vez","letra","música","receita","parte"]),
        ("primeiro", ["dia","lugar","trabalho","passo","teste"]),
        ("deus", ["abençoe","é","obrigado","te"]),
        ("graças", ["a","deus"]),
        ("tamo", ["junto","aí","bem"]),
        ("fica", ["bem","aqui","tranquilo","suave","difícil"]),
        ("vem", ["aqui","comigo","cá","logo","amanhã"]),
        ("vai", ["dar","ficar","ser","embora","bem","trabalhar"]),
        ("dá", ["pra","para","certo","errado","muito"]),
        ("tem", ["que","muito","pouco","tempo","dinheiro","como"]),
        ("tenho", ["que","muito","pouco","tempo","medo","fé"]),
        ("gosto", ["de","muito","disso","dessa","desse"]),
        ("amo", ["você","música","minha","essa","esse"]),
        ("sinto", ["muito","saudade","falta","bem","mal"]),
        ("acho", ["que","bom","ruim","difícil","fácil"]),
        ("penso", ["em","que","muito","nisso","em você"]),
        ("sei", ["que","não","disso","bem","lá"]),
        ("consigo", ["fazer","ir","ver","trabalhar","gravar"]),
        ("posso", ["fazer","ir","ver","mandar","ajudar"]),
        ("quer", ["fazer","ir","ver","mandar","saber"]),
        ("pode", ["fazer","ir","ver","mandar","ser"]),
        ("precisa", ["melhorar","de","fazer","ir","ajuda"]),
        ("melhorar", ["muito","mais","isso","agora","sempre"]),
        ("continuar", ["trabalhando","tentando","sem","assim","aqui"]),
        ("sem", ["parar","medo","pressa","problema","dinheiro"]),
        ("tudo", ["bem","certo","errado","isso","junto"]),
        ("nada", ["disso","mais","bem","errado","aqui"]),
        ("alguém", ["aqui","sabe","pode","quer","viu"]),
        ("ninguém", ["sabe","pode","quer","viu","aqui"]),
        ("melhorando", ["muito","mas","bastante","agora"]),
        ("cheio", ["de","disso"]),
        ("falta", ["melhorar","muito","pouco"]),
        ],
        uniquingKeysWith: { first, _ in first })

    /// Previsão de próxima palavra pelo contexto (bigramas).
    /// Sem contexto conhecido: inícios de frase mais prováveis.
    public static func nextWords(after previous: [String],
                                 limit: Int = 3) -> [String] {
        let prev = previous.last?.lowercased() ?? ""
        if let next = bigrams[prev] { return Array(next.prefix(limit)) }
        if previous.isEmpty { return Array(["eu","você","não"].prefix(limit)) }
        return Array(["eu","você","não"].filter { $0 != prev }.prefix(limit))
    }

    /// Bônus de contexto: 0 = sem relação, maior = colocação provável.
    static func contextBoost(candidate: String, previous: [String]) -> Double {
        guard let prev = previous.last?.lowercased(),
              let next = bigrams[prev],
              let i = next.firstIndex(of: candidate.lowercased())
        else { return 0 }
        return Double(60 - i * 6)   // 60, 54, 48...
    }

    /// Sugestões ordenadas: correção direta, acento, prefixo, distância.
    public static func suggestions(for raw: String,
                                   learned: Set<String> = [],
                                   learnedCorrections: [String: String] = [:],
                                   previous: [String] = [],
                                   limit: Int = 3) -> [String] {
        let w = raw.lowercased()
        guard w.count >= 1, w.allSatisfy({ $0.isLetter }) else { return [] }
        let fw = folded(w)
        // Sem union(): copiar o Set de milhares a cada tecla era
        // custo puro de alocação na extensão.
        let known = vocabulary.contains(w) || learned.contains(w)
        // Bônus de contexto pré-computado 1x (antes: lookup de
        // bigrama + firstIndex para cada candidata pontuada).
        var boosts: [String: Double] = [:]
        if let prev = previous.last?.lowercased(), let next = bigrams[prev] {
            for (i, cand) in next.enumerated() {
                boosts[cand.lowercased()] = Double(60 - i * 6)
            }
        }
        var scores: [String: Double] = [:]
        func score(_ cand: String, _ base: Double) {
            guard cand != w, !cand.contains(" ") || base >= 900 else { return }
            let total = base + (boosts[cand.lowercased()] ?? 0)
                + (learned.contains(cand) ? 80 : 0)
                - Double(min(freq(cand), 2000)) / 40.0   // frequência real
                - Double(abs(cand.count - w.count)) * 4  // tamanho parecido
            if total > (scores[cand] ?? -1e9) { scores[cand] = total }
        }
        // 1) Aprendizado e mapa explícito vencem tudo.
        if let c = learnedCorrections[w] { score(c, 1000) }
        if let c = corrections[w], c != w { score(c, 950) }
        if let e = expansions[w] { score(e, 700) }
        // 2-4) Uma passada só sobre o cache sem acento:
        // acento, prefixo e edição (só candidata parecida:
        // mesma inicial ou vizinha QWERTY, distância curta).
        let firstNeighbors: [Character: String] = [
            "q":"wa","w":"qeas","e":"wrsd","r":"etdf","t":"ryfg","y":"tugh",
            "u":"yijh","i":"uojk","o":"ipkl","p":"ol","a":"qwsz","s":"awedxz",
            "d":"serfcx","f":"drtgcv","g":"ftyhbv","h":"gyujnb","j":"huiknm",
            "k":"jiolm","l":"kopç","z":"asx","x":"zsdc","c":"xdfv","v":"cfgb",
            "b":"vghn","n":"bhjm","m":"njk","ç":"lp",
        ]
        let first = fw.first ?? " "
        let allowedFirsts = Set([first] + Array(firstNeighbors[first] ?? ""))
        let maxDist = w.count <= 3 ? 1 : 2
        var prefixScored = 0
        for (v, fv) in foldedVocabulary where v != w {
            if fv == fw { score(v, 900); continue }
            if fv.hasPrefix(fw) {
                // Prefixo curto casa centenas; cache por frequência
                // garante que as 80 primeiras são as que importam.
                // A varredura continua p/ acento/distância.
                guard prefixScored < 80 else { continue }
                prefixScored += 1
                let extra = v.count - w.count
                if !(known && !(extra <= 2 || v.hasSuffix("ndo")
                                 || v.hasSuffix("mente"))) {
                    score(v, 620 - Double(extra) * 22)
                }
                continue
            }
            guard !known, w.count >= 2,
                  let vf = fv.first, allowedFirsts.contains(vf),
                  abs(v.count - w.count) <= maxDist else { continue }
            let d = distance(fw, fv)
            guard d >= 1, d <= maxDist else { continue }
            if d == 2 && (w.count < 5 || (w.count < 8 && freq(v) > 1200)) { continue }
            score(v, d == 1 ? 780 : (w.count >= 7 ? 680 : 560))
        }
        // Mesmo tamanho antes do folded(): vocabulário salvo
        // grande não paga applyingTransform por palavra/tecla.
        for v in learned where v != w && v.count == w.count
            && folded(v) == fw { score(v, 900) }
        // Palavra aprendida completa por prefixo (vocabulário do
        // dono sugere antes do genérico).
        for v in learned where v != w && folded(v).hasPrefix(fw) {
            score(v, 700 - Double(v.count - w.count) * 20)
        }
        // Candidata do contexto que casa o prefixo digitado sobe.
        for (cand, boost) in boosts where folded(cand).hasPrefix(fw) {
            score(cand, 640 + boost)
        }
        var ranked = scores.sorted { $0.value > $1.value }.map { $0.key }
        // 5) Completar até 3 SEM absurdo: previsão pelo contexto
        //    (bigramas) e depois prefixo frequente. Nunca palavra
        //    aleatória da mesma inicial.
        if ranked.count < limit {
            for n in nextWords(after: previous + [w], limit: 6)
            where !ranked.contains(n) && n != w {
                ranked.append(n)
                if ranked.count >= limit { break }
            }
        }
        if ranked.count < limit {
            for v in (common + extraCommon)
            where folded(v).hasPrefix(String(fw.prefix(1))) && v != w
                && !ranked.contains(v) && freq(v) < 300 {
                ranked.append(v)
                if ranked.count >= limit { break }
            }
        }
        return Array(ranked.prefix(limit))
    }

    /// Correção óbvia apenas: mapa explícito (sem ambíguas).
    /// Para a parte antes do hífen/apóstrofo, onde a correção
    /// agressiva poderia quebrar composto válido (guarda-chuva).
    public static func obviousCorrection(for raw: String) -> String? {
        let w = raw.lowercased()
        guard w.count >= 2, w.allSatisfy({ $0.isLetter }),
              !ambiguousAccentForms.contains(w) else { return nil }
        // Conservadora: só o mapa explícito troca sozinho.
        // Acento único sem mapa (celula->célula) vira sugestão.
        if let c = corrections[w] { return c == w ? nil : c }
        return nil
    }

    /// Correção segura para aplicar sozinha ao apertar espaço.
    /// Nil = não mexe (palavra conhecida, nome próprio, dúvida).
    public static func confidentCorrection(
        for raw: String,
        learned: Set<String> = [],
        learnedCorrections: [String: String] = [:],
        sentenceStart: Bool = false,
        previous: [String] = []) -> String? {
        let w = raw.lowercased()
        guard w.count >= 2, w.allSatisfy({ $0.isLetter }) else { return nil }
        // Nome próprio (maiúscula no meio da frase) não se corrige
        // sozinho. No início da frase a maiúscula é do auto-shift:
        // sem esta distinção, "Sujestoes " nunca corrigia e
        // "sujestoes " corrigia — a 1ª palavra ficava de fora.
        if !sentenceStart, raw.first?.isUppercase == true,
           !raw.dropFirst().allSatisfy({ $0.isUppercase }) {
            // Nome próprio no meio da frase: nunca troca
            // sozinho, nem pelo mapa (conservadora).
            return nil
        }
        // Aprendizado do dono: palavra que ele manteve (learned)
        // nunca é trocada. Correção aprendida NÃO troca palavra
        // certa conhecida: tocar "quero" uma vez p/ "quer" não
        // pode fazer "ele quer" virar "ele quero" para sempre
        // (a sugestão aprendida continua aparecendo na barra).
        if learned.contains(w) { return nil }
        // Ambígua COM contexto inequívoco corrige: "ainda não
        // esta bom" / "em português esta burra" é verbo, não
        // demonstrativo. Sem contexto da lista, segue sugestão.
        if ambiguousAccentForms.contains(w) || w == "esta" {
            let prev = previous.last?.lowercased() ?? ""
            let contextual: [String: [String: String]] = [
                "esta": ["não":"está","ainda":"está","já":"está",
                         "ele":"está","ela":"está","você":"está",
                         "isso":"está","teclado":"está",
                         "correção":"está","português":"está",
                         "frase":"está","palavra":"está",
                         "coisa":"está","tudo":"está"],
                "forca": ["muita":"força","com":"força","sem":"força",
                          "mais":"força","minha":"força","sua":"força"],
                "pais": ["no":"país","do":"país","ao":"país","pelo":"país"],
                "duvida": ["sem":"dúvida","uma":"dúvida","minha":"dúvida"],
                "inicio": ["no":"início","do":"início","ao":"início"],
                "analise": ["uma":"análise","minha":"análise"],
            ]
            if let fix = contextual[w]?[prev] { return fix }
            if ambiguousAccentForms.contains(w) { return nil }
            // "esta" sem contexto verbal: demonstrativo válido.
            if w == "esta" { return nil }
        }
        if let c = learnedCorrections[w] {
            if vocabulary.contains(w) { return nil }
            return c == w ? nil : c
        }
        if let c = corrections[w] { return c == w ? nil : c }
        // Palavra já COM acento/cedilha foi escrita de propósito:
        // graça/mudança/três nunca viram fraca/dança/tes.
        if folded(w) != w { return nil }
        if vocabulary.contains(w) { return nil }
        let fw = folded(w)
        // Pontuação unificada, perfil CONSERVADOR (decisão
        // GPT, 2026-12-16, substitui a correção forte): troca
        // sozinha só erro de 1 edição inequívoco — transposição,
        // vizinha QWERTY ou letra faltando/sobrando no meio —
        // com margem larga. O resto (acento, distância 2+,
        // inicial trocada, incompleta, ambígua) é sugestão.
        let neighbors: [Character: String] = [
            "q":"wa","w":"qeas","e":"wrsd","r":"etdf","t":"ryfg","y":"tugh",
            "u":"yijh","i":"uojk","o":"ipkl","p":"ol","a":"qwsz","s":"awedxz",
            "d":"serfcx","f":"drtgcv","g":"ftyhbv","h":"gyujnb","j":"huiknm",
            "k":"jiolm","l":"kopç","z":"asx","x":"zsdc","c":"xdfv","v":"cfgb",
            "b":"vghn","n":"bhjm","m":"njk","ç":"lp",
        ]
        // Curta (<=3): conservadora — só mapa explícito e
        // aprendizado (acima) trocam sozinhos; transposição
        // genérica vira sugestão (gíria "ae" não vira "se",
        // "nad" não vira "and"/"dna" por chute).
        if w.count <= 3 { return nil }
        // Agrupa por forma sem acento: "esta" e "está" são a
        // MESMA candidata p/ margem — competindo entre si,
        // bloqueavam "edta" (margem < 6) e nada corrigia.
        // Dentro do grupo vence a forma de maior score
        // (contexto/frequência decidem o acento).
        var groups: [String: (form: String, score: Double, dist: Int)] = [:]
        func add(_ v: String, _ base: Double, _ dist: Int = 1) {
            let score = base
                - 9.0 * log10(Double(min(freq(v), 3000) + 10))
                + contextBoost(candidate: v, previous: previous) / 4.0
            let key = folded(v)
            if score > (groups[key]?.score ?? -1e9) {
                groups[key] = (v, score, dist)
            }
        }
        for (v, fv) in foldedBase {
            // Acento sozinho NÃO troca automático (conservadora):
            // celula->célula e forca->força são sugestão tocável.
            if fv == fw { continue }
            guard fv.first == fw.first else { continue }
            // Palavra incompleta não se completa sozinha.
            if fv.count > fw.count, fv.hasPrefix(fw) { continue }
            let d = distance(fw, fv)
            if d == 1 {
                guard abs(fv.count - fw.count) <= 1 else { continue }
                if fv.count == fw.count {
                    let a = Array(fw), b = Array(fv)
                    let diffs = a.indices.filter { a[$0] != b[$0] }
                    if diffs.count == 2 { add(v, 102) }
                    else if diffs.count == 1,
                            neighbors[a[diffs[0]]]?.contains(b[diffs[0]]) ?? false {
                        add(v, 100)
                    }
                } else { add(v, 94) }
            } else if d == 2, fw.count >= 7 {
                // Distância 2 só em palavra longa, candidata
                // frequente e esqueleto parecido (prefixo+sufixo
                // comuns >= 4): "peoblmeas"->problemas,
                // "portigies"->português. Margem maior abaixo.
                guard abs(fv.count - fw.count) <= 1,
                      freq(v) < 2000 else { continue }
                let a = Array(fw), b = Array(fv)
                var pre = 0
                while pre < min(a.count, b.count), a[pre] == b[pre] { pre += 1 }
                var suf = 0
                while suf < min(a.count, b.count) - pre,
                      a[a.count - 1 - suf] == b[b.count - 1 - suf] { suf += 1 }
                guard pre + suf >= (fw.count >= 9 ? 3 : 4) else { continue }
                add(v, 88, 2)
            }
        }
        for v in learned where v.count == w.count && folded(v) == fw {
            add(v, 105)
        }
        let ranked = groups.values.sorted { $0.score > $1.score }
        guard let best = ranked.first else { return nil }
        let second = ranked.count > 1 ? ranked[1].score : -1e9
        // Margem 6 (distância 1) / 12 (distância 2): abaixo
        // disso é ambíguo e só a sugestão decide.
        let margin: Double = best.dist == 2 ? 12 : 6
        guard best.score >= 55, best.score - second >= margin else { return nil }
        return best.form
    }

    /// Levenshtein com transposição simples (Damerau leve).
    static func distance(_ a: String, _ b: String) -> Int {
        var x = Array(a), y = Array(b)
        // Corta prefixo/sufixo comuns: DP roda só no miolo que
        // difere (palavra longa parecida não paga matriz cheia
        // a cada tecla na varredura de sugestões).
        while let xf = x.first, let yf = y.first, xf == yf {
            x.removeFirst(); y.removeFirst()
        }
        while let xl = x.last, let yl = y.last, xl == yl {
            x.removeLast(); y.removeLast()
        }
        if x.isEmpty { return y.count }
        if y.isEmpty { return x.count }
        var prevPrev = [Int](repeating: 0, count: y.count + 1)
        var prev = Array(0...y.count)
        var curr = [Int](repeating: 0, count: y.count + 1)
        for i in 1...x.count {
            curr[0] = i
            for j in 1...y.count {
                let cost = x[i - 1] == y[j - 1] ? 0 : 1
                curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
                if i > 1, j > 1, x[i - 1] == y[j - 2], x[i - 2] == y[j - 1] {
                    curr[j] = min(curr[j], prevPrev[j - 2] + 1)
                }
            }
            prevPrev = prev; prev = curr
        }
        return prev[y.count]
    }
}
