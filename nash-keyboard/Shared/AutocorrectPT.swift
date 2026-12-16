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
        ("trabaho", "trabalho"), ("celula", "celular"), ("mensagen", "mensagem"),
        ("imagem", "imagem"), ("viagem", "viagem"), ("comeco", "começo"),
        ("cabeca", "cabeça"), ("forca", "força"), ("graca", "graça"),
        ("praca", "praça"), ("crianca", "criança"), ("esperanca", "esperança"),
        ("mudanca", "mudança"), ("danca", "dança"), ("ingles", "inglês"),
        ("portugues", "português"), ("frances", "francês"), ("tres", "três"),
        ("mes", "mês"), ("raiz", "raiz"), ("feliz", "feliz"),
        ("vez", "vez"), ("talvez", "talvez"), ("estou", "estou"),
        ("estao", "estão"), ("sao", "são"), ("vao", "vão"),
        ("dao", "dão"), ("fao", "falam"), ("quer", "quer"),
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
        ],
        uniquingKeysWith: { first, _ in first })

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

    static let vocabulary: Set<String> = {
        var v = Set(common)
        v.formUnion(LocalDictionary.words.keys)
        v.formUnion(LocalDictionary.slang.keys)
        for phrase in LocalDictionary.phrases.keys {
            v.formUnion(phrase.split(separator: " ").map(String.init))
        }
        return v
    }()

    static func folded(_ s: String) -> String {
        s.lowercased()
            .applyingTransform(.stripDiacritics, reverse: false) ?? s.lowercased()
    }

    public static func isKnown(_ word: String, learned: Set<String> = []) -> Bool {
        let w = word.lowercased()
        return vocabulary.contains(w) || learned.contains(w)
            || corrections[w] == w
    }

    /// Sugestões ordenadas: correção direta, acento, prefixo, distância.
    public static func suggestions(for raw: String,
                                   learned: Set<String> = [],
                                   limit: Int = 3) -> [String] {
        let w = raw.lowercased()
        guard w.count >= 2, w.allSatisfy({ $0.isLetter }) else { return [] }
        var out: [String] = []
        func add(_ s: String?) {
            guard let s, s != w, !out.contains(s) else { return }
            out.append(s)
        }
        if let c = corrections[w], c != w { add(c) }
        add(expansions[w])
        let vocab = vocabulary.union(learned)
        if !vocab.contains(w) {
            // Mesma palavra sem acento/cedilha: nao→não, coracao→coração.
            let fw = folded(w)
            for v in vocab where folded(v) == fw { add(v) }
            // Distância de edição (troca de letras vizinhas etc.).
            let maxDist = w.count <= 4 ? 1 : 2
            let candidates: [String] = vocab.filter {
                abs($0.count - w.count) <= maxDist
            }
            var scored: [(String, Int)] = []
            for v in candidates {
                let d = distance(fw, folded(v))
                if d > 0 && d <= maxDist { scored.append((v, d)) }
            }
            scored.sort { $0.1 < $1.1 || ($0.1 == $1.1 && $0.0.count < $1.0.count) }
            for (v, _) in scored { add(v) }
        }
        // Completar prefixo (digitando): traba→trabalho.
        if w.count >= 3 {
            for v in vocab.sorted(by: { ($0.count, $0) < ($1.count, $1) })
            where v.hasPrefix(w) && v != w { add(v) }
        }
        return Array(out.prefix(limit))
    }

    /// Correção segura para aplicar sozinha ao apertar espaço.
    /// Nil = não mexe (palavra conhecida, nome próprio, dúvida).
    public static func confidentCorrection(for raw: String,
                                           learned: Set<String> = []) -> String? {
        let w = raw.lowercased()
        guard w.count >= 2, w.allSatisfy({ $0.isLetter }) else { return nil }
        // Nome próprio (maiúscula no meio) não se corrige sozinho.
        if raw.first?.isUppercase == true, !raw.dropFirst().allSatisfy({ $0.isUppercase }) {
            // Início de frase também é maiúscula: só corrige erro óbvio.
            guard let c = corrections[w], c != w else { return nil }
            return c
        }
        if let c = corrections[w] { return c == w ? nil : c }
        let vocab = vocabulary.union(learned)
        if vocab.contains(w) { return nil }
        let fw = folded(w)
        let accentMatches = vocab.filter { folded($0) == fw }
        if accentMatches.count == 1 { return accentMatches.first }
        // Distância 1 confiante no espaço: candidato único,
        // palavra >=4 e NÃO é prefixo de palavra conhecida
        // (incompleta tipo "trab" nunca vira outra).
        // Vizinhança física QWERTY: x por c, w por e etc. (digitação rápida).
        let neighbors: [Character: String] = [
            "q":"wa","w":"qeas","e":"wrsd","r":"etdf","t":"ryfg","y":"tugh",
            "u":"yijh","i":"uojk","o":"ipkl","p":"ol","a":"qwsz","s":"awedxz",
            "d":"serfcx","f":"drtgcv","g":"ftyhbv","h":"gyujnb","j":"huiknm",
            "k":"jiolm","l":"kop","z":"asx","x":"zsdc","c":"xdfv","v":"cfgb",
            "b":"vghn","n":"bhjm","m":"njk",
        ]
        var neighborHits = Set<String>()
        let chars = Array(fw)
        for i in chars.indices {
            for n in neighbors[chars[i]] ?? "" {
                var c = chars; c[i] = n
                let cand = String(c)
                if vocab.contains(cand) { neighborHits.insert(cand) }
                if let fix = corrections[cand], fix != cand { neighborHits.insert(fix) }
            }
        }
        if neighborHits.count == 1 { return neighborHits.first }
        guard w.count >= 4, !vocab.contains(where: { $0.hasPrefix(w) })
        else { return nil }
        var near: [String] = []
        for v in vocab where abs(v.count - w.count) <= 1 {
            if distance(fw, folded(v)) == 1 { near.append(v) }
        }
        return near.count == 1 ? near.first : nil
    }

    /// Levenshtein com transposição simples (Damerau leve).
    static func distance(_ a: String, _ b: String) -> Int {
        let x = Array(a), y = Array(b)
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
