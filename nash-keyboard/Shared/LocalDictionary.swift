import Foundation

/// Dicionário local PT→EN (fallback offline e instantâneo).
/// Não substitui o Apple Translation: é rede de segurança quando o
/// pacote de idioma não foi baixado ou o sistema é < iOS 17.4.
/// Frases inteiras têm prioridade sobre palavra a palavra.
public enum LocalDictionary {
    public static let phrases: [String: String] = Dictionary(
        [
        ("bom dia", "good morning"), ("boa noite", "good night"), ("boa tarde", "good afternoon"),
        ("muito obrigado", "thank you very much"), ("muito obrigada", "thank you very much"), ("por favor", "please"),
        ("com licença", "excuse me"), ("até logo", "see you later"), ("tudo bem", "how are you"),
        ("estou bem", "I'm fine"), ("não entendi", "I didn't understand"), ("pode repetir", "can you repeat that"),
        ("quanto custa", "how much is it"), ("onde fica", "where is"), ("eu quero", "I want"),
        ("eu preciso", "I need"), ("eu vou", "I'm going to"), ("vamos lá", "let's go"),
        ("sem problema", "no problem"), ("boa sorte", "good luck"), ("parabéns", "congratulations"),
        ("feliz aniversário", "happy birthday"), ("te amo", "I love you"), ("sinto muito", "I'm sorry"),
        ("de nada", "you're welcome"), ("com certeza", "for sure"), ("mais ou menos", "more or less"),
        ("agora mesmo", "right now"), ("hoje à noite", "tonight"), ("amanhã de manhã", "tomorrow morning"),
        ],
        uniquingKeysWith: { first, _ in first })

    public static let words: [String: String] = Dictionary(
        [
        ("eu", "I"), ("você", "you"), ("ele", "he"),
        ("ela", "she"), ("nós", "we"), ("eles", "they"),
        ("meu", "my"), ("minha", "my"), ("seu", "your"),
        ("sua", "your"), ("o", "the"), ("a", "the"),
        ("um", "a"), ("uma", "a"), ("de", "of"),
        ("do", "of the"), ("da", "of the"), ("em", "in"),
        ("no", "in the"), ("na", "in the"), ("para", "to"),
        ("com", "with"), ("sem", "without"), ("e", "and"),
        ("ou", "or"), ("mas", "but"), ("não", "not"),
        ("sim", "yes"), ("que", "that"), ("isso", "that"),
        ("isto", "this"), ("muito", "very"), ("pouco", "little"),
        ("mais", "more"), ("menos", "less"), ("bem", "well"),
        ("mal", "badly"), ("bom", "good"), ("boa", "good"),
        ("ruim", "bad"), ("grande", "big"), ("pequeno", "small"),
        ("novo", "new"), ("velho", "old"), ("hoje", "today"),
        ("amanhã", "tomorrow"), ("ontem", "yesterday"), ("agora", "now"),
        ("depois", "later"), ("antes", "before"), ("sempre", "always"),
        ("nunca", "never"), ("aqui", "here"), ("ali", "there"),
        ("lá", "there"), ("onde", "where"), ("quando", "when"),
        ("porque", "because"), ("como", "how"), ("quem", "who"),
        ("casa", "house"), ("rua", "street"), ("cidade", "city"),
        ("trabalho", "work"), ("dinheiro", "money"), ("tempo", "time"),
        ("dia", "day"), ("noite", "night"), ("manhã", "morning"),
        ("tarde", "afternoon"), ("semana", "week"), ("mês", "month"),
        ("ano", "year"), ("vida", "life"), ("amor", "love"),
        ("música", "music"), ("som", "sound"), ("voz", "voice"),
        ("letra", "lyrics"), ("ritmo", "rhythm"), ("palavra", "word"),
        ("frase", "sentence"), ("nome", "name"), ("amigo", "friend"),
        ("amiga", "friend"), ("irmão", "brother"), ("irmã", "sister"),
        ("mãe", "mother"), ("pai", "father"), ("filho", "son"),
        ("filha", "daughter"), ("gente", "people"), ("homem", "man"),
        ("mulher", "woman"), ("criança", "child"), ("comida", "food"),
        ("água", "water"), ("café", "coffee"), ("cerveja", "beer"),
        ("carro", "car"), ("moto", "motorcycle"), ("ônibus", "bus"),
        ("avião", "plane"), ("telefone", "phone"), ("celular", "cell phone"),
        ("computador", "computer"), ("fazer", "to do"), ("falar", "to speak"),
        ("dizer", "to say"), ("ir", "to go"), ("vir", "to come"),
        ("ver", "to see"), ("ouvir", "to hear"), ("saber", "to know"),
        ("querer", "to want"), ("precisar", "to need"), ("poder", "can"),
        ("ter", "to have"), ("ser", "to be"), ("estar", "to be"),
        ("ficar", "to stay"), ("chegar", "to arrive"), ("sair", "to leave"),
        ("entrar", "to enter"), ("comprar", "to buy"), ("vender", "to sell"),
        ("pagar", "to pay"), ("ganhar", "to earn"), ("perder", "to lose"),
        ("achar", "to find"), ("pensar", "to think"), ("sentir", "to feel"),
        ("viver", "to live"), ("morrer", "to die"), ("amar", "to love"),
        ("odiar", "to hate"), ("gostar", "to like"), ("cantar", "to sing"),
        ("dançar", "to dance"), ("tocar", "to play"), ("escrever", "to write"),
        ("ler", "to read"), ("estudar", "to study"), ("aprender", "to learn"),
        ("ensinar", "to teach"), ("ajudar", "to help"), ("obrigado", "thank you"),
        ("obrigada", "thank you"), ("desculpa", "sorry"), ("oi", "hi"),
        ("olá", "hello"), ("tchau", "bye"), ("valeu", "thanks"),
        ("beleza", "alright"), ("certo", "right"), ("errado", "wrong"),
        ("verdade", "truth"), ("mentira", "lie"), ("sonho", "dream"),
        ("medo", "fear"), ("força", "strength"), ("paz", "peace"),
        ("guerra", "war"), ("rei", "king"), ("rainha", "queen"),
        ("ouro", "gold"), ("prata", "silver"), ("fogo", "fire"),
        ("terra", "earth"), ("céu", "sky"), ("mar", "sea"),
        ("sol", "sun"), ("lua", "moon"), ("estrela", "star"),
        ("coração", "heart"), ("alma", "soul"), ("mente", "mind"),
        ("corpo", "body"), ("olho", "eye"), ("mão", "hand"),
        ("cabeça", "head"), ("boca", "mouth"), ("pé", "foot"),
        ("sangue", "blood"), ("pele", "skin"),
        ("estou", "am"), ("está", "is"), ("são", "are"), ("sou", "am"),
        ("é", "is"), ("tem", "has"), ("têm", "have"), ("quero", "want"),
        ("preciso", "need"), ("posso", "can"), ("sei", "know"),
        ("vou", "go"), ("vem", "come"), ("vai", "go"), ("foi", "was"),
        ("era", "was"), ("dá", "gives"), ("faz", "does"), ("diz", "says"),
        ("também", "also"), ("porém", "however"), ("então", "so"),
        ("já", "already"), ("ainda", "still"), ("só", "only"),
        ("até", "until"), ("sobre", "about"), ("entre", "between"),
        ("testando", "testing"), ("melhorando", "improving"),
        ("cheio", "full"), ("falta", "needs"),
        ],
        uniquingKeysWith: { first, _ in first })

    /// Modo música/gíria: trap, rua e estúdio — o diferencial Nash.
    public static let slang: [String: String] = Dictionary(
        [
        ("grana", "cash"), ("bufunfa", "money"), ("corre", "hustle"),
        ("trampo", "job"), ("rolê", "hangout"), ("balada", "party"),
        ("festa", "party"), ("som", "track"), ("beat", "beat"),
        ("base", "beat"), ("pista", "dance floor"), ("palco", "stage"),
        ("show", "concert"), ("fã", "fan"), ("fama", "fame"),
        ("sucesso", "success"), ("fracasso", "failure"), ("luta", "struggle"),
        ("vitória", "victory"), ("derrota", "defeat"), ("inimigo", "enemy"),
        ("aliado", "ally"), ("parceiro", "partner"), ("mano", "bro"),
        ("mina", "girl"), ("cara", "dude"), ("malandro", "hustler"),
        ("esperto", "smart"), ("bobo", "fool"), ("doido", "crazy"),
        ("louco", "crazy"), ("brabo", "tough"), ("foda", "dope"),
        ("maneiro", "cool"), ("legal", "cool"), ("chato", "boring"),
        ("top", "top-tier"), ("quebrada", "hood"), ("favela", "favela"),
        ("periferia", "outskirts"), ("centro", "downtown"), ("bairro", "neighborhood"),
        ("esquina", "corner"), ("beco", "alley"), ("muro", "wall"),
        ("grade", "gate"), ("portão", "gate"), ("corrente", "chain"),
        ("anel", "ring"), ("relógio", "watch"), ("tênis", "sneakers"),
        ("roupa", "clothes"), ("estilo", "style"), ("moda", "fashion"),
        ("marca", "brand"), ("carro", "car"), ("moto", "bike"),
        ("grau", "wheelie"), ("skate", "skateboard"), ("rima", "rhyme"),
        ("verso", "verse"), ("refrão", "chorus"), ("ponte", "bridge"),
        ("intro", "intro"), ("outro", "outro"), ("flow", "flow"),
        ("métrica", "meter"), ("punchline", "punchline"), ("freestyle", "freestyle"),
        ("batalha", "battle"), ("microfone", "microphone"), ("fone", "headphones"),
        ("caixa", "speaker"), ("grave", "bass"), ("agudo", "treble"),
        ("mixagem", "mixing"), ("masterização", "mastering"), ("gravação", "recording"),
        ("estúdio", "studio"), ("produtor", "producer"), ("artista", "artist"),
        ("cantor", "singer"), ("rapper", "rapper"), ("compositor", "songwriter"),
        ("público", "audience"), ("clipe", "music video"), ("câmera", "camera"),
        ("luz", "light"), ("brilho", "shine"), ("sombra", "shadow"),
        ("escuridão", "darkness"), ("noite", "night"), ("madrugada", "late night"),
        ("amanhecer", "sunrise"), ("sobreviver", "to survive"), ("vencer", "to win"),
        ("cair", "to fall"), ("levantar", "to rise"), ("correr", "to run"),
        ("voar", "to fly"), ("brilhar", "to shine"), ("queimar", "to burn"),
        ("congelar", "to freeze"),
        ],
        uniquingKeysWith: { first, _ in first })

    public static func translateWord(_ raw: String, slangMode: Bool) -> String? {
        let w = raw.lowercased().trimmingCharacters(in: .punctuationCharacters)
        if slangMode, let s = slang[w] { return s }
        return words[w] ?? slang[w]
    }

    /// Tradução local aproximada, marcada como tal na UI.
    public static func translate(_ text: String, slangMode: Bool) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        // Pontuação final fora da busca de frase: "bom dia!" traduz.
        var core = trimmed
        var trailing = ""
        while let last = core.last, ".!?".contains(last) {
            trailing = String(last) + trailing
            core.removeLast()
        }
        if let phrase = phrases[core.lowercased()] {
            return capitalizeLike(phrase, original: trimmed) + trailing
        }
        let tokens = trimmed.split(separator: " ").map(String.init)
        let out = tokens.map { token -> String in
            // Pontuação dos DOIS lados: "(você)" -> "(you)",
            // nunca tradução + resto da palavra.
            var start = token.startIndex
            var end = token.endIndex
            while start < end, token[start].isPunctuation {
                start = token.index(after: start)
            }
            while end > start {
                let prev = token.index(before: end)
                if token[prev].isPunctuation { end = prev } else { break }
            }
            let word = String(token[start..<end])
            guard !word.isEmpty,
                  let translated = translateWord(word, slangMode: slangMode)
            else { return token }
            return String(token[..<start]) + translated + String(token[end...])
        }.joined(separator: " ")
        return capitalizeLike(out, original: trimmed)
    }

    private static func capitalizeLike(_ s: String, original: String) -> String {
        guard let first = original.first, first.isUppercase, let sFirst = s.first
        else { return s }
        return sFirst.uppercased() + s.dropFirst()
    }
}
