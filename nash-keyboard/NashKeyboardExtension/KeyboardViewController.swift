import UIKit
import SwiftUI
import AVFoundation
import AudioToolbox

/// Extensão de teclado Nash Ω — escrita do zero.
/// Fluxo: digita PT → barra ao vivo mostra EN → toque na barra
/// substitui o texto → toque numa palavra salva vocabulário+frase.
final class KeyboardViewController: UIInputViewController {
    private let model = KeyboardModel()
    private var hosting: UIHostingController<KeyboardView>?

    override func viewDidLoad() {
        super.viewDidLoad()
        model.proxy = { [weak self] in self?.textDocumentProxy }
        model.onNextKeyboard = { [weak self] in self?.advanceToNextInputMode() }

        let host = UIHostingController(rootView: KeyboardView(model: model))
        // Altura FIXA: teclas nunca se mexem ao digitar.
        let height = view.heightAnchor.constraint(
            equalToConstant: KeyboardView.totalHeight)
        height.priority = UILayoutPriority(999)
        height.isActive = true
        host.view.backgroundColor = .clear
        host.view.translatesAutoresizingMaskIntoConstraints = false
        addChild(host)
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        host.didMove(toParent: self)
        hosting = host
    }

    override func textDidChange(_ textInput: UITextInput?) {
        super.textDidChange(textInput)
        model.refreshFromProxy()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        model.needsGlobe = needsInputModeSwitchKey
        model.hasFullAccess = hasFullAccess
        model.refreshFromProxy()
    }
}

/// Estado do teclado. O texto "antes do cursor" é a fonte da verdade:
/// a barra traduz a última frase digitada.
final class KeyboardModel: ObservableObject {
    var proxy: () -> UITextDocumentProxy? = { nil }
    var onNextKeyboard: () -> Void = {}
    @Published var needsGlobe = false
    /// Haptic/som em extensão exigem Acesso Total; sem ele,
    /// nem tentar (iOS ignora e é caminho suspeito de crash).
    var hasFullAccess = false

    @Published var currentText = ""          // texto antes do cursor
    @Published var translation = ""          // EN ao vivo
    @Published var translationIsLocal = true // dicionário vs Apple Translation
    @Published var shifted = false
    @Published var capsLock = false
    @Published var numbersMode = false
    @Published var symbolsMode = false   // segunda página 123 (#+=)
    @Published var suggestions: [String] = []  // correção PT (barra)
    @Published var slangMode = true          // modo música/gíria ligado
    @Published var savedFlash: String?       // feedback "salvo: palavra"
    @Published var selectedWord: (pt: String, en: String)?

    private let speech = AVSpeechSynthesizer()
    /// Haptic leve de tecla (reutilizado: criar por toque atrasa).
    /// Em extensão de teclado, vibração exige Acesso Total ligado
    /// (já pedido pelo Nash); sem ele, o iOS ignora em silêncio.
    private let keyHaptic = UIImpactFeedbackGenerator(style: .light)

    /// Feedback de tecla igual ao nativo: vibração leve + clique
    /// iOS (1104). O som do sistema respeita o modo silencioso e
    /// o ajuste "Som do teclado" do iPhone.
    func keyFeedback() {
        guard hasFullAccess else { return }
        keyHaptic.impactOccurred(intensity: 0.6)
        keyHaptic.prepare()
        AudioServicesPlaySystemSound(1104)
    }

    init() { keyHaptic.prepare() }
    private var lastShiftTap: Date?
    private var backspaceTimer: Timer?
    private var backspaceDelay: DispatchWorkItem?
    private var backspacePressing = false
    private var dismissedWord: String?
    /// Vocabulário salvo pelo dono: nunca corrigir essas palavras.
    private lazy var learnedWords: Set<String> =
        Set(VocabStore.load().map { $0.wordPT.lowercased() })
            .union(VocabStore.loadKeptWords())
    private lazy var learnedCorrections: [String: String] =
        VocabStore.loadCorrections()

    /// Letra provável como próxima (hitbox inteligente da View).
    private var likelyCache: (word: String, letters: Set<Character>)?
    func isLikelyNext(_ key: String) -> Bool {
        let word = currentWord
        guard !word.isEmpty, let ch = key.lowercased().first else { return false }
        if likelyCache?.word != word {
            likelyCache = (word, AutocorrectPT.likelyNextLetters(for: word))
        }
        return likelyCache?.letters.contains(ch) ?? false
    }

    /// Última frase COM pontuação final. Após "?" a frase NÃO some:
    /// continua sendo a frase recém-fechada (tradução e pronúncia
    /// seguem disponíveis) até começar a próxima.
    var currentSentence: String {
        let separators: Set<Character> = [".", "!", "?", "\n"]
        let trimmed = currentText.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return "" }
        // Segmento após o último separador interno.
        var start = trimmed.startIndex
        var idx = trimmed.startIndex
        while idx < trimmed.endIndex {
            if separators.contains(trimmed[idx]),
               trimmed.index(after: idx) < trimmed.endIndex {
                start = trimmed.index(after: idx)
            }
            idx = trimmed.index(after: idx)
        }
        let segment = String(trimmed[start...])
            .trimmingCharacters(in: .whitespaces)
        return segment.isEmpty ? trimmed : segment
    }

    func refreshFromProxy() {
        currentText = proxy()?.documentContextBeforeInput ?? ""
        updateLocalTranslation()
        updateSuggestions()
    }

    /// Palavra sendo digitada (letras no fim do texto antes do cursor).
    var currentWord: String {
        var word = ""
        for ch in currentText.reversed() {
            if ch.isLetter { word.insert(ch, at: word.startIndex) } else { break }
        }
        return word
    }

    /// Palavras anteriores à atual (contexto p/ bigramas/ranking).
    var previousWords: [String] {
        let before = currentWord.isEmpty
            ? currentText : String(currentText.dropLast(currentWord.count))
        return before.lowercased()
            .split(whereSeparator: { !$0.isLetter })
            .map(String.init).suffix(3).map { $0 }
    }

    func updateSuggestions() {
        let word = currentWord
        guard !numbersMode, dismissedWord != word else {
            suggestions = []
            return
        }
        if word.isEmpty {
            // Após espaço/pontuação: previsão pelo contexto (bigramas).
            suggestions = currentText.hasSuffix("?")
                ? ["sim", "não", "obrigado"]
                : AutocorrectPT.nextWords(after: previousWords)
            return
        }
        guard word.count >= 2 else {
            suggestions = ["eu", "você", "não"].filter { $0 != word }
            return
        }
        suggestions = AutocorrectPT.suggestions(
            for: word, learned: learnedWords,
            learnedCorrections: learnedCorrections,
            previous: previousWords)
            .map { cased($0, like: word) }
    }

    private func cased(_ s: String, like word: String) -> String {
        guard word.first?.isUppercase == true, let f = s.first else { return s }
        return f.uppercased() + s.dropFirst()
    }

    /// Toque numa sugestão: troca a palavra atual por ela + espaço.
    func applySuggestion(_ suggestion: String) {
        let word = currentWord
        // Aprende: esse erro passa a corrigir sozinho.
        if !word.isEmpty, word.lowercased() != suggestion.lowercased() {
            VocabStore.learnCorrection(from: word, to: suggestion)
            learnedCorrections[word.lowercased()] = suggestion.lowercased()
        }
        keyFeedback()
        for _ in word { proxy()?.deleteBackward() }
        proxy()?.insertText(suggestion + " ")
        dismissedWord = nil
        refreshFromProxy()
    }

    /// Toque na palavra original (aspas): mantém como está.
    func keepCurrentWord() {
        keyFeedback()
        // Aprende: palavra mantida nunca mais é corrigida.
        if !currentWord.isEmpty {
            VocabStore.keepWord(currentWord)
            learnedWords.insert(currentWord.lowercased())
            VocabStore.forgetCorrection(for: currentWord)
            learnedCorrections.removeValue(forKey: currentWord.lowercased())
        }
        dismissedWord = currentWord
        suggestions = []
    }

    /// Shift estilo iPhone: toque = maiúscula 1x, toque duplo = caps.
    func toggleShift() {
        keyFeedback()
        let now = Date()
        if capsLock {
            capsLock = false; shifted = false
        } else if let last = lastShiftTap, now.timeIntervalSince(last) < 0.35 {
            capsLock = true; shifted = true
        } else {
            shifted.toggle()
        }
        lastShiftTap = now
    }

    /// Toque: apaga exatamente 1. Segurar: repete só após 0,5s.
    func backspacePressBegan() {
        guard !backspacePressing else { return }
        backspacePressing = true
        keyFeedback()
        backspace()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.backspacePressing else { return }
            self.backspaceTimer = Timer.scheduledTimer(
                withTimeInterval: 0.09, repeats: true) { [weak self] _ in
                self?.backspace()
            }
        }
        backspaceDelay = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: work)
    }

    func backspacePressEnded() {
        backspacePressing = false
        backspaceDelay?.cancel(); backspaceDelay = nil
        backspaceTimer?.invalidate(); backspaceTimer = nil
    }

    func updateLocalTranslation() {
        let sentence = currentSentence
        var out = LocalDictionary.translate(sentence, slangMode: slangMode)
        // Preserva ? ! . final na tradução (frase não some no "?").
        if let last = sentence.last, ".!?".contains(last),
           !out.isEmpty, out.last != last { out += String(last) }
        translation = out
        translationIsLocal = true
    }

    /// Apple Translation (quando disponível) sobrescreve a local.
    func applySystemTranslation(_ text: String) {
        guard !text.isEmpty else { return }
        translation = text
        translationIsLocal = false
    }

    func insert(_ s: String) {
        // Correção automática SÓ ao fechar a palavra (pontuação);
        // nunca durante a digitação da palavra.
        if [".", ",", "?", "!", ";", ":"].contains(s) {
            applyConfidentCorrection()
        }
        proxy()?.insertText(s)
        keyFeedback()
        if shifted && !capsLock { shifted = false }
        refreshFromProxy()
    }

    private var lastCorrection: (original: String, applied: String)?
    func backspace() {
        // Recuperação: apagar logo após correção restaura o original.
        if let lc = lastCorrection, currentText.hasSuffix(lc.applied + " ") {
            for _ in (lc.applied + " ") { proxy()?.deleteBackward() }
            proxy()?.insertText(lc.original + " ")
            // Desfez a correção: aprende a não repetir.
            VocabStore.keepWord(lc.original)
            learnedWords.insert(lc.original.lowercased())
            VocabStore.forgetCorrection(for: lc.original)
            learnedCorrections.removeValue(forKey: lc.original.lowercased())
            dismissedWord = lc.original
            lastCorrection = nil
            refreshFromProxy(); return
        }
        lastCorrection = nil
        proxy()?.deleteBackward()
        refreshFromProxy()
    }

    /// Espaço: aplica correção PT confiante; espaço duplo vira ". "
    /// (igual ao teclado do iPhone).
    func space() {
        if currentText.hasSuffix(" "),
           !currentText.hasSuffix(". "),
           let before = currentText.dropLast().last, before.isLetter {
            keyFeedback()
            proxy()?.deleteBackward()
            proxy()?.insertText(". ")
            shifted = !capsLock
            refreshFromProxy()
            return
        }
        if applyConfidentCorrection() {
            keyFeedback()
            proxy()?.insertText(" ")
            refreshFromProxy()
            return
        }
        insert(" ")
    }
    /// Token atual com hífen/apóstrofo interno (ex.: correcao-automatica,
    /// d'água). Sem separador interno, é a palavra atual.
    var currentToken: String {
        var token = ""
        for ch in currentText.reversed() {
            if ch.isLetter || ch == "-" || ch == "'" {
                token.insert(ch, at: token.startIndex)
            } else { break }
        }
        // Separador nas pontas não faz parte do token.
        while let f = token.first, !f.isLetter { token.removeFirst() }
        while let l = token.last, !l.isLetter { token.removeLast() }
        return token
    }

    /// Aplica correção confiante na palavra atual. True se trocou.
    /// Com hífen/apóstrofo, corrige cada parte (correcao-automatica →
    /// correção-automática); parte correta/curta fica intacta.
    @discardableResult
    private func applyConfidentCorrection() -> Bool {
        let word = currentWord
        guard !numbersMode, !word.isEmpty, dismissedWord != word
        else { return false }
        let token = currentToken
        // Partes e separadores: última parte usa correção confiante;
        // partes antes de hífen/apóstrofo só correção óbvia, pra não
        // quebrar composto válido fora do vocabulário (guarda-chuva).
        var parts: [String] = [""]
        var separators: [Character] = []
        for ch in token {
            if ch.isLetter { parts[parts.count - 1].append(ch) }
            else { separators.append(ch); parts.append("") }
        }
        var applied = ""
        for (i, part) in parts.enumerated() {
            let fix = i == parts.count - 1
                ? AutocorrectPT.confidentCorrection(
                    for: part, learned: learnedWords,
                    learnedCorrections: learnedCorrections)
                : AutocorrectPT.obviousCorrection(for: part)
            applied += fix.map { cased($0, like: part) } ?? part
            if i < separators.count { applied.append(separators[i]) }
        }
        guard applied != token else { return false }
        for _ in token { proxy()?.deleteBackward() }
        proxy()?.insertText(applied)
        lastCorrection = (token, applied)
        return true
    }

    func newline() {
        applyConfidentCorrection()
        insert("\n")
    }

    /// Toque na barra: apaga a frase PT e escreve a tradução EN.
    func replaceWithTranslation() {
        let sentence = currentSentence
        guard !sentence.isEmpty, !translation.isEmpty,
              sentence.lowercased() != translation.lowercased() else { return }
        // Apaga só o trecho da frase atual (sem comer o "." anterior).
        // Apaga exatamente a frase exibida (com pontuação), nada além.
        let segment = currentText.hasSuffix(sentence) ? sentence
            : String(currentText.suffix(sentence.count))
        for _ in segment { proxy()?.deleteBackward() }
        proxy()?.insertText(translation)
        refreshFromProxy()
    }

    /// Toque numa palavra da frase: mostra significado e salva.
    func tapWord(_ pt: String) {
        let en = LocalDictionary.translateWord(pt, slangMode: slangMode)
            ?? LocalDictionary.translate(pt, slangMode: slangMode)
        selectedWord = (pt, en)
        VocabStore.add(wordPT: pt.lowercased(), wordEN: en,
                       sentencePT: currentSentence,
                       sentenceEN: translation)
        savedFlash = pt.lowercased()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            if self?.savedFlash == pt.lowercased() { self?.savedFlash = nil }
        }
    }

    func speakTranslation() {
        // Com "?" a tradução continua; se estiver vazia, recalcula.
        if translation.isEmpty { updateLocalTranslation() }
        guard !translation.isEmpty else { return }
        let utterance = AVSpeechUtterance(string: translation)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.92
        speech.stopSpeaking(at: .immediate)
        speech.speak(utterance)
    }

    func speakWord(_ en: String) {
        let utterance = AVSpeechUtterance(string: en)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        speech.speak(utterance)
    }
}
