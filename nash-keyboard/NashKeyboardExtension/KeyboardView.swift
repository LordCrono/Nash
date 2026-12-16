import SwiftUI
#if canImport(Translation)
import Translation
#endif

/// Teclado Nash Ω com layout do iPhone (PT-BR): mesmas fileiras,
/// proporções e espaçamentos do teclado nativo, identidade roxa.
/// Barra de tradução fixa de 76pt mostra a frase inteira (fonte
/// encolhe se longa; toque no ⤢ expande em overlay) e a faixa de
/// sugestões PT fica logo abaixo dela, como no iOS.
struct KeyboardView: View {
    @ObservedObject var model: KeyboardModel
    /// IDs de POSIÇÃO (slot), não de rótulo: segurar uma tecla e
    /// trocar p/ 123 com outro dedo mudava o rótulo no meio do
    /// gesto, o onEnded removia o ID errado e a tecla morria
    /// até o teclado fechar.
    @State private var pressedKeys: Set<String> = []
    /// Rótulo realmente inserido por slot
    /// pode inserir o vizinho; o popup mostra o que entrou).
    @State private var pressedLabels: [String: String] = [:]
    @State private var accentKey: String? = nil
    /// Caixa da letra inserida ao abrir acentos: insert()
    /// consome o shift, então sem guardar, "A" segurado
    /// oferecia "á" minúsculo e trocava a caixa da letra.
    @State private var accentUpper = false
    /// Timer por tecla: um timer único fazia soltar um dedo
    /// cancelar o toque longo do outro dedo ainda segurando.
    @State private var accentTimers: [String: DispatchWorkItem] = [:]
    /// Barra expandida (overlay): mostra frase inteira + palavras PT
    /// sem mover as teclas — só cobre a área superior até fechar.
    @State private var barExpanded = false

    private let bg = Color(red: 0.07, green: 0.05, blue: 0.13)
    private let keyBg = Color(red: 0.23, green: 0.19, blue: 0.38)
    private let specialBg = Color(red: 0.13, green: 0.10, blue: 0.24)
    private let accent = Color(red: 0.85, green: 0.30, blue: 0.75)
    private let blue = Color(red: 0.30, green: 0.55, blue: 1.0)

    // Medidas do teclado nativo (pontos, retrato).
    // Teclas mais altas/largas (padrão iOS ampliado): visual
    // 52pt de altura, gap menor = alvo maior, menos erro.
    private var keyHeight: CGFloat { model.compact ? 38 : 50 }
    private let hGap: CGFloat = 5
    private let vGap: CGFloat = 8
    private let sideMargin: CGFloat = 3

    /// Altura total FIXA: barra e sugestões têm espaço reservado
    /// sempre, então as teclas nunca mudam de posição ao digitar.
    /// Conta: barra 76 + sugestões 34 + 4 fileiras de 58 = 342
    /// + 4 espaçamentos de 4,5 = 360 (+10 de padding = 370).
    /// (Antes o VStack usava spacing 6: somava 366 num frame de
    /// 360 e o conteúdo vazava 3pt p/ cima e p/ baixo.)
    static let totalHeight: CGFloat = 370
    private var barHeight: CGFloat { model.compact ? 52 : 76 }

    /// Fonte da tradução encolhe conforme a frase cresce, pra
    /// caber inteira na barra fixa sem cortar. Área de texto da
    /// barra ≈42pt: 2 linhas até ~90 chars, 3 até ~210.
    private var translationFontSize: CGFloat {
        switch model.translation.count {
        case ..<45: return 15.5
        case ..<90: return 12.5
        case ..<140: return 11
        case ..<210: return 9.5
        default: return 9
        }
    }

    var body: some View {
        VStack(spacing: 4.5) {
            translationBar
                .frame(height: barHeight)
            suggestionBar
            keys
            bottomRow
        }
        .frame(height: (model.compact ? 300 : Self.totalHeight) - 10)
        .padding(.horizontal, sideMargin)
        .padding(.top, 4)
        .padding(.bottom, 6)
        .background(bg)
        // Sem isto, o SwiftUI desconta a safe area do home
        // indicator (34pt) da altura e empurra/clipa as teclas;
        // os 370 já são a altura total da extensão.
        .ignoresSafeArea(.container, edges: .bottom)
        .overlay(alignment: .top) {
            if barExpanded { expandedBar }
        }
        // Popup de acentos na raiz: dentro da tecla ele ficava
        // totalmente fora dos bounds dela (offset -62) e o toque
        // podia cair na fileira/sugestão acima em vez do acento.
        .overlay { accentPopup }
        .onChange(of: model.translation) { _, _ in
            if model.translation.isEmpty { barExpanded = false }
        }
        // Popup aberto + espaço/apagar/sugestão/tradução: o texto
        // mudou, o acento não pode trocar o caractere errado
        // depois (ex.: apagar o espaço e somar "aá" de novo).
        .onChange(of: model.currentText) { _, _ in accentKey = nil }
        .onChange(of: model.numbersMode) { _, _ in accentKey = nil }
        .onDisappear {
            // Gesto cancelado pelo sistema pode não chamar
            // onEnded: sem reset, tecla pressionada ficava morta
            // na próxima abertura do teclado.
            pressedKeys = []
            pressedLabels = [:]
            accentKey = nil
            accentUpper = false
            accentTimers.values.forEach { $0.cancel() }
            accentTimers = [:]
            barExpanded = false
        }
        .modifier(SystemTranslation(model: model))
    }

    /// Posição do popup de acentos sobre a tecla segurada,
    /// presa dentro da largura da tela (13 Mini = 375pt).
    @ViewBuilder
    private var accentPopup: some View {
        if let key = accentKey, !accents(for: key).isEmpty {
            GeometryReader { geo in
                let list: [String] = accents(for: key)
                let countF: CGFloat = CGFloat(list.count)
                let popupWidth: CGFloat = countF * 40 + (countF - 1) * 2 + 8
                let unit: CGFloat = (geo.size.width - sideMargin * 2) / 10
                let pos = accentPosition(for: key)
                let xCenter: CGFloat = sideMargin + pos.centerUnits * unit
                let minX: CGFloat = sideMargin
                let maxX: CGFloat = geo.size.width - sideMargin - popupWidth
                let x: CGFloat = min(max(xCenter - popupWidth / 2, minX), maxX)
                let topRows: CGFloat = 4 + barHeight + 4.5 + 34 + 4.5
                let rowOffset: CGFloat = CGFloat(pos.row) * (keyHeight + vGap)
                let y: CGFloat = topRows + rowOffset - 62
                HStack(spacing: 2) {
                    ForEach(list, id: \.self) { accented in
                        Text(accented)
                            .font(.system(size: 22))
                            .foregroundColor(.white)
                            .frame(width: 40, height: 48)
                            .background(keyBg)
                            .cornerRadius(8)
                            .contentShape(Rectangle())
                            .onTapGesture {
                                accentKey = nil
                                model.replaceLastInserted(with: accented)
                            }
                    }
                }
                .padding(4)
                .background(specialBg)
                .cornerRadius(10)
                .shadow(color: .black.opacity(0.5), radius: 4, y: 2)
                .offset(x: x, y: y)
            }
        }
    }

    /// Fileira e centro horizontal (em unidades de tecla) das
    /// teclas com acento. Fileira 3 começa após shift de 1,5.
    private func accentPosition(for key: String)
        -> (row: Int, centerUnits: CGFloat) {
        switch key {
        case "e": return (0, 2.5)
        case "i": return (0, 7.5)
        case "o": return (0, 8.5)
        case "u": return (0, 6.5)
        case "a": return (1, 0.5)
        case "c": return (2, 1.5 + 2.5)
        case "n": return (2, 1.5 + 5.5)
        default: return (0, 5)
        }
    }

    // MARK: Barra de tradução ao vivo (76pt fixos, frase inteira)
    private var translationBar: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 8) {
                Text(model.slangMode ? "♪" : "EN")
                    .font(.caption.bold())
                    .foregroundColor(accent)
                    .frame(minWidth: 44, minHeight: 24)
                    .contentShape(Rectangle())
                    .onTapGesture { model.toggleSlang() }
                if !model.translation.isEmpty {
                    Text("toque usa a tradução")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.4))
                        .lineLimit(1)
                }
                Spacer()
                if model.translationIsLocal && !model.translation.isEmpty {
                    Text(model.systemTranslationUnavailable
                         ? "local · baixe PT+EN em Ajustes>Traduzir"
                         : "local")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.4))
                        .lineLimit(1)
                }
                // Expandir: frase muito longa + palavras PT tocáveis,
                // em overlay — as teclas não se mexem.
                Button {
                    accentKey = nil
                    barExpanded = true
                } label: {
                    Image(systemName: "arrow.up.left.and.arrow.down.right")
                        .font(.caption.bold())
                        .foregroundColor(.white.opacity(0.75))
                        .frame(width: 40, height: 24)
                        .contentShape(Rectangle())
                }
                .disabled(model.translation.isEmpty)
                Button(action: model.speakTranslation) {
                    Image(systemName: "speaker.wave.2.fill")
                        .foregroundColor(blue)
                        .frame(width: 40, height: 24)
                        .contentShape(Rectangle())
                }
                .disabled(model.translation.isEmpty)
            }

            if model.translation.isEmpty {
                Text("Digite em português…")
                    .font(.subheadline)
                    .foregroundColor(.white.opacity(0.45))
                    .frame(maxWidth: .infinity, maxHeight: .infinity,
                           alignment: .topLeading)
            } else {
                // Frase INTEIRA visível: fonte encolhe com o tamanho
                // e o texto quebra em quantas linhas precisar dentro
                // dos 76pt. Só frase extrema rola (com indicador e
                // rolagem automática pro fim, onde está digitando).
                ScrollViewReader { proxy in
                    ScrollView(.vertical,
                               showsIndicators: model.translation.count > 210) {
                        Text(model.translation)
                            .font(.system(size: translationFontSize,
                                          weight: .semibold))
                            .foregroundColor(.white)
                            .multilineTextAlignment(.leading)
                            .lineSpacing(1)
                            .minimumScaleFactor(0.8)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(Rectangle())
                            .onTapGesture { model.replaceWithTranslation() }
                            .id("translationText")
                    }
                    .onChange(of: model.translation) { _, _ in
                        proxy.scrollTo("translationText", anchor: .bottom)
                    }
                }
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(barGradient)
        .cornerRadius(12)
    }

    private var barGradient: LinearGradient {
        LinearGradient(colors: [Color(red: 0.25, green: 0.10, blue: 0.45),
                                Color(red: 0.10, green: 0.15, blue: 0.45)],
                       startPoint: .leading, endPoint: .trailing)
    }

    /// Barra expandida (toque no ⤢): frase completa em fonte maior,
    /// palavras PT tocáveis (salva vocabulário) e botão de usar a
    /// tradução. Overlay sobre a área superior — altura total e
    /// posição das teclas não mudam; fechar volta ao normal.
    private var expandedBar: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(model.slangMode ? "♪" : "EN")
                    .font(.caption.bold()).foregroundColor(accent)
                Spacer()
                Button { model.speakTranslation() } label: {
                    Image(systemName: "speaker.wave.2.fill")
                        .foregroundColor(blue)
                        .frame(width: 40, height: 32)
                        .contentShape(Rectangle())
                }
                Button { barExpanded = false } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundColor(.white.opacity(0.6))
                        .frame(width: 40, height: 32)
                        .contentShape(Rectangle())
                }
            }
            ScrollView(.vertical, showsIndicators: true) {
                VStack(alignment: .leading, spacing: 10) {
                    Text(model.translation)
                        .font(.system(size: max(translationFontSize, 15),
                                      weight: .semibold))
                        .foregroundColor(.white)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    // Palavras PT tocáveis, com quebra de linha.
                    FlowLayout(spacing: 4) {
                        ForEach(Array(model.currentSentence
                            .split(separator: " ").map(String.init).enumerated()),
                                id: \.offset) { _, word in
                            Text(word)
                                .font(.caption)
                                .foregroundColor(model.savedFlash == word
                                    .lowercased()
                                    .trimmingCharacters(
                                        in: .punctuationCharacters)
                                    ? .green : .white.opacity(0.75))
                                .padding(.horizontal, 8).padding(.vertical, 6)
                                .background(Color.white.opacity(0.10))
                                .cornerRadius(6)
                                .onTapGesture { model.tapWord(word) }
                        }
                    }
                    if let sel = model.selectedWord { wordChip(sel) }
                }
            }
            Button {
                barExpanded = false
                model.replaceWithTranslation()
            } label: {
                Text("Usar tradução")
                    .font(.subheadline.bold()).foregroundColor(.white)
                    .frame(maxWidth: .infinity, minHeight: 38)
                    .background(accent.opacity(0.85))
                    .cornerRadius(10)
            }
            .buttonStyle(.plain)
        }
        .padding(12)
        .frame(height: 264)
        .background(barGradient)
        .cornerRadius(14)
        .overlay(RoundedRectangle(cornerRadius: 14)
            .stroke(Color.white.opacity(0.18), lineWidth: 1))
        .shadow(color: .black.opacity(0.55), radius: 10, y: 4)
        .padding(.horizontal, sideMargin)
        .padding(.top, 6)
    }

    // MARK: Sugestões PT (igual iOS: "original" | correção | alternativa)
    private var suggestionBar: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let hasWord = !model.currentWord.isEmpty
            // Com palavra: original estreita + 3 sugestões (antes
            // a 3ª nunca aparecia). Sem palavra: 3 previsões.
            HStack(spacing: 0) {
                if hasWord {
                    suggestionSlot("\"\(model.currentWord)\"", bold: false) {
                        model.keepCurrentWord()
                    }
                    .frame(width: (w - 3) * 0.25)
                    divider
                }
                ForEach(0..<3, id: \.self) { i in
                    if i > 0 { divider }
                    suggestionSlot(
                        i < model.suggestions.count ? model.suggestions[i] : "",
                        bold: i == 0) {
                        if i < model.suggestions.count {
                            model.applySuggestion(model.suggestions[i])
                        }
                    }
                    .frame(width: hasWord ? (w - 3) * 0.25 : (w - 2) / 3)
                }
            }
        }
        .frame(height: 34)
        .background(Color.white.opacity(0.06))
        .cornerRadius(10)
    }

    private var divider: some View {
        Rectangle().fill(Color.white.opacity(0.15)).frame(width: 1, height: 20)
    }

    private func suggestionSlot(_ label: String, bold: Bool,
                                action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(bold ? .subheadline.bold() : .subheadline)
                .foregroundColor(bold ? .white : .white.opacity(0.75))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(label.isEmpty)
    }

    private func wordChip(_ sel: (pt: String, en: String)) -> some View {
        HStack(spacing: 8) {
            Text(sel.pt).bold().foregroundColor(.white)
            Image(systemName: "arrow.right").foregroundColor(accent)
            Text(sel.en).foregroundColor(blue)
            Button { model.speakWord(sel.en) } label: {
                Image(systemName: "speaker.wave.2").foregroundColor(blue)
                    .frame(width: 36, height: 32)
                    .contentShape(Rectangle())
            }
            Text("salvo ✓").font(.caption).foregroundColor(.green)
            Spacer()
            Button { model.selectedWord = nil } label: {
                Image(systemName: "xmark.circle.fill")
                    .foregroundColor(.white.opacity(0.5))
                    .frame(width: 36, height: 32)
                    .contentShape(Rectangle())
            }
        }
        .font(.subheadline)
        .padding(.horizontal, 10).padding(.vertical, 6)
        .background(Color.white.opacity(0.07))
        .cornerRadius(10)
    }

    // MARK: Fileiras (idênticas ao iPhone PT-BR)
    private var topRows: [[String]] {
        if model.numbersMode && model.symbolsMode {
            return [["[","]","{","}","#","%","^","*","+","="],
                    ["_","\\","|","~","<",">","€","£","¥","•"]]
        }
        if model.numbersMode {
            return [["1","2","3","4","5","6","7","8","9","0"],
                    ["-","/",":",";","(",")","$","&","@","\""]]
        }
        return [["q","w","e","r","t","y","u","i","o","p"],
                ["a","s","d","f","g","h","j","k","l","ç"]]
    }

    private var thirdRowLetters: [String] {
        model.numbersMode ? [".", ",", "?", "!", "'"]
                          : ["z","x","c","v","b","n","m"]
    }

    private var keys: some View {
        VStack(spacing: 0) {
            // Larguras por fração da tela (13 Mini = 375pt): cada
            // tecla ocupa exatamente 1/10 da largura disponível,
            // gap incluído no slot — nada estoura pra direita.
            GeometryReader { geo in
                let unit = geo.size.width / 10
                VStack(spacing: 0) {
                    ForEach(Array(topRows.enumerated()), id: \.offset) { r, row in
                        HStack(spacing: 0) {
                            ForEach(Array(row.enumerated()), id: \.offset) { i, key in
                                letterKey(key, width: unit,
                                          slot: "r\(r)c\(i)")
                            }
                        }
                    }
                }
            }
            .frame(height: (keyHeight + vGap) * 2)
            thirdRow
        }
    }

    /// Fileira 3: shift/#+= e apagar com 1,5x a largura da letra,
    /// como no nativo.
    private var thirdRow: some View {
        GeometryReader { geo in
            let letters = thirdRowLetters
            // unidades: especial 1.5 + letras + especial 1.5
            let units = CGFloat(letters.count) + 3
            let unit = geo.size.width / units
            HStack(spacing: 0) {
                if model.numbersMode {
                    specialKey(model.symbolsMode ? "123" : "#+=",
                               width: unit * 1.5, id: "symbols") {
                        model.symbolsMode.toggle()
                    }
                } else {
                    shiftKey(width: unit * 1.5)
                }
                ForEach(Array(letters.enumerated()), id: \.offset) { i, key in
                    letterKey(key, width: unit, slot: "r2c\(i)")
                }
                backspaceKey(width: unit * 1.5)
            }
        }
        .frame(height: keyHeight + vGap)
    }

    private func letterKey(_ key: String, width: CGFloat,
                           slot: String) -> some View {
        let label = (!model.numbersMode && (model.shifted || model.capsLock))
            ? key.uppercased() : key
        // Hitbox maior que o visual: cobre os gaps. Insere no
        // toque (down), como o iOS. Estado POR TECLA: toque
        // sobreposto de dois dedos não perde letra (antes um
        // pressedKey único ignorava a segunda tecla).
        return Text(label)
            .font(.system(size: model.numbersMode ? 21 : 25))
            .foregroundColor(.white)
            .frame(width: width - hGap, height: keyHeight)
            .background(pressedKeys.contains(slot)
                        ? Color.white.opacity(0.35) : keyBg)
            .cornerRadius(5)
            .shadow(color: .black.opacity(0.45), radius: 0, x: 0, y: 1)
            .frame(width: width, height: keyHeight + vGap)
            .contentShape(Rectangle())
            .overlay(alignment: .top) {
                // Popup da letra pressionada (só visual; o popup
                // de acentos tocável vive na raiz, ver accentPopup).
                if pressedKeys.contains(slot), accentKey != key,
                   !model.numbersMode {
                    Text(pressedLabels[slot] ?? label)
                        .font(.system(size: 32))
                        .foregroundColor(.white)
                        .frame(width: 52, height: 58)
                        .background(keyBg)
                        .cornerRadius(10)
                        .shadow(color: .black.opacity(0.5), radius: 4, y: 2)
                        .offset(y: -62)
                        .allowsHitTesting(false)
                }
            }
            .simultaneousGesture(DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    guard !pressedKeys.contains(slot) else { return }
                    accentKey = nil
                    // Sem hitbox de vizinhança (decisão GPT,
                    // 2026-12-16): a tecla tocada é a tecla
                    // inserida, inclusive nas bordas. A área de
                    // toque continua sendo o slot inteiro.
                    let chosen = key
                    pressedKeys.insert(slot)
                    let out = (!model.numbersMode
                               && (model.shifted || model.capsLock))
                        ? chosen.uppercased() : chosen
                    pressedLabels[slot] = out
                    model.insert(out)
                    // Segurar 0,45s abre os acentos da tecla.
                    if !accents(for: key).isEmpty {
                        accentTimers[key]?.cancel()
                        let work = DispatchWorkItem {
                            if pressedKeys.contains(slot) {
                                accentUpper = pressedLabels[slot]?
                                    .first?.isUppercase ?? false
                                accentKey = key
                            }
                        }
                        accentTimers[key] = work
                        DispatchQueue.main.asyncAfter(
                            deadline: .now() + 0.45, execute: work)
                    }
                }
                .onEnded { _ in
                    pressedKeys.remove(slot)
                    pressedLabels.removeValue(forKey: slot)
                    accentTimers[key]?.cancel()
                    accentTimers.removeValue(forKey: key)
                })
    }

    private func accents(for key: String) -> [String] {
        let upper = accentUpper || model.shifted || model.capsLock
        let list: [String]
        switch key {
        case "a": list = ["á","à","â","ã","ä"]
        case "e": list = ["é","ê","è","ë"]
        case "i": list = ["í","î","ì","ï"]
        case "o": list = ["ó","ô","õ","ò","ö"]
        case "u": list = ["ú","û","ù","ü"]
        case "c": list = ["ç"]
        case "n": list = ["ñ"]
        default: list = []
        }
        return upper ? list.map { $0.uppercased() } : list
    }

    /// Toque-no-down pra teclas especiais/espaço/retorno:
    /// Button dispara ao soltar e atrasa/perde na digitação rápida.
    private func downGesture(_ id: String,
                             action: @escaping () -> Void) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { _ in
                guard !pressedKeys.contains(id) else { return }
                pressedKeys.insert(id)
                action()
            }
            .onEnded { _ in pressedKeys.remove(id) }
    }

    private func specialKey(_ label: String, width: CGFloat, id: String,
                            action: @escaping () -> Void) -> some View {
        Text(label)
            .font(.system(size: 16))
            .foregroundColor(.white)
            .frame(width: width - hGap, height: keyHeight)
            .background(pressedKeys.contains(id)
                        ? Color.white.opacity(0.35) : specialBg)
            .cornerRadius(5)
            .frame(width: width, height: keyHeight + vGap)
            .contentShape(Rectangle())
            .shadow(color: .black.opacity(0.45), radius: 0, x: 0, y: 1)
            .simultaneousGesture(downGesture(id) {
                model.keyFeedback(); action()
            })
    }

    private func shiftKey(width: CGFloat) -> some View {
        let active = model.shifted || model.capsLock
        return Image(systemName: model.capsLock ? "capslock.fill" : "shift.fill")
            .font(.system(size: 18))
            .foregroundColor(active ? .black : .white)
            .frame(width: width - hGap, height: keyHeight)
            .background(active ? Color.white : specialBg)
            .cornerRadius(5)
            .frame(width: width, height: keyHeight + vGap)
            .contentShape(Rectangle())
            .shadow(color: .black.opacity(0.45), radius: 0, x: 0, y: 1)
            .simultaneousGesture(downGesture("shift") { model.toggleShift() })
    }

    private func backspaceKey(width: CGFloat) -> some View {
        Image(systemName: "delete.left")
            .font(.system(size: 20))
            .foregroundColor(.white)
            .frame(width: width - hGap, height: keyHeight)
            .background(pressedKeys.contains("backspace")
                        ? Color.white.opacity(0.35) : specialBg)
            .cornerRadius(5)
            .shadow(color: .black.opacity(0.45), radius: 0, x: 0, y: 1)
            .frame(width: width, height: keyHeight + vGap)
            .contentShape(Rectangle())
            // Um gesto só: toque apaga 1; segurar repete após 0,5s.
            // (onTap+onLongPress juntos apagavam várias por toque.)
            .simultaneousGesture(DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    pressedKeys.insert("backspace")
                    model.backspacePressBegan()
                }
                .onEnded { _ in
                    pressedKeys.remove("backspace")
                    model.backspacePressEnded()
                })
    }

    /// Fileira inferior: frações somando 100% da largura —
    /// 123 12,5% · globo 10% · espaço 55% · retorno 22,5%.
    /// Globo sempre visível (troca de teclado).
    private var bottomRow: some View {
        GeometryReader { geo in
            let w = geo.size.width
            HStack(spacing: 0) {
                specialKey(model.numbersMode ? "ABC" : "123",
                           width: w * 0.125, id: "mode") {
                    model.numbersMode.toggle()
                    if !model.numbersMode { model.symbolsMode = false }
                    model.updateSuggestions()
                }
                Image(systemName: "globe")
                    .font(.system(size: 20))
                    .foregroundColor(.white)
                    .frame(width: w * 0.10 - hGap, height: keyHeight)
                    .background(specialBg)
                    .cornerRadius(5)
                    .shadow(color: .black.opacity(0.45),
                            radius: 0, x: 0, y: 1)
                    .frame(width: w * 0.10, height: keyHeight + vGap)
                    .contentShape(Rectangle())
                    .simultaneousGesture(downGesture("globe") {
                        model.keyFeedback(); model.onNextKeyboard()
                    })
                Text("espaço")
                    .font(.system(size: 15))
                    .foregroundColor(.white.opacity(0.6))
                    .frame(width: w * 0.55 - hGap, height: keyHeight)
                    .background(pressedKeys.contains("space")
                                ? Color.white.opacity(0.35) : keyBg)
                    .cornerRadius(5)
                    .shadow(color: .black.opacity(0.45),
                            radius: 0, x: 0, y: 1)
                    .frame(width: w * 0.55, height: keyHeight + vGap)
                    .contentShape(Rectangle())
                    .simultaneousGesture(downGesture("space") { model.space() })
                Text(model.returnLabel)
                    .font(.system(size: 16))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .foregroundColor(.white)
                    .frame(width: w * 0.225 - hGap, height: keyHeight)
                    .background(pressedKeys.contains("return")
                                ? Color.white.opacity(0.5)
                                : accent.opacity(0.85))
                    .cornerRadius(5)
                    .shadow(color: .black.opacity(0.45),
                            radius: 0, x: 0, y: 1)
                    .frame(width: w * 0.225, height: keyHeight + vGap)
                    .contentShape(Rectangle())
                    .simultaneousGesture(downGesture("return") { model.newline() })
            }
        }
        .frame(height: keyHeight + vGap)
    }
}

/// Layout que quebra em linhas (palavras PT da barra de tradução).
struct FlowLayout: Layout {
    var spacing: CGFloat = 4

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews,
                      cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0
        for sub in subviews {
            let size = sub.sizeThatFits(.unspecified)
            if x + size.width > maxWidth, x > 0 {
                x = 0; y += rowHeight + spacing; rowHeight = 0
            }
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: maxWidth == .infinity ? x : maxWidth,
                      height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize,
                       subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for sub in subviews {
            let size = sub.sizeThatFits(.unspecified)
            if x + size.width > bounds.maxX, x > bounds.minX {
                x = bounds.minX; y += rowHeight + spacing; rowHeight = 0
            }
            sub.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

/// Apple Translation on-device. `translationTask` em extensão de
/// teclado só existe no iOS 18+ (deployment target segue 17.4).
/// Em iOS < 18 — ou se o pacote PT↔EN não estiver baixado — a barra
/// usa o dicionário local (marcado "local"), que o model já atualiza
/// a cada tecla; a tradução do sistema só sobrescreve quando chega.
private struct SystemTranslation: ViewModifier {
    @ObservedObject var model: KeyboardModel

    func body(content: Content) -> some View {
        #if canImport(Translation)
        if #available(iOS 18.0, *) {
            content.translationTask(
                source: Locale.Language(identifier: "pt-BR"),
                target: Locale.Language(identifier: "en-US")
            ) { session in
                // Traduz a frase atual sempre que ela muda. Só
                // recalcula a frase quando o texto muda: polling
                // ocioso não varre o documento a cada 350ms.
                // Falha (pacote PT↔EN não baixado) NÃO marca a
                // frase como traduzida: antes o try? engolia o
                // erro, `last` já estava setado e o dedupe de
                // texto impedia qualquer retry — a barra ficava
                // no dicionário local pra sempre, sem aviso.
                var last = ""
                var lastText: String? = nil
                var prepared = false
                var retryAfter = Date.distantPast
                while !Task.isCancelled {
                    let text = await MainActor.run { model.currentText }
                    let retryDue = Date() >= retryAfter
                        && retryAfter != Date.distantPast
                    if text == lastText, !retryDue {
                        try? await Task.sleep(nanoseconds: 350_000_000)
                        continue
                    }
                    lastText = text
                    let sentence = await MainActor.run { model.currentSentence }
                    if sentence != last, !sentence.isEmpty {
                        // Debounce: só traduz quando a frase
                        // estabiliza (digitação rápida não enfileira
                        // tradução de cada letra).
                        try? await Task.sleep(nanoseconds: 300_000_000)
                        let stable = await MainActor.run { model.currentSentence }
                        guard stable == sentence else { continue }
                        if !prepared {
                            prepared = true
                            // Pede o download do pacote se faltar;
                            // em extensão pode só falhar — aí o
                            // aviso na barra orienta o dono.
                            try? await session.prepareTranslation()
                        }
                        do {
                            let response = try await session.translate(sentence)
                            last = sentence
                            retryAfter = Date.distantPast
                            let translated = response.targetText
                            await MainActor.run {
                                // Só aplica se a frase não mudou no caminho.
                                if model.currentSentence == sentence {
                                    model.applySystemTranslation(translated)
                                }
                            }
                        } catch {
                            // Tenta de novo em 10s (ou na próxima
                            // mudança de frase), sem martelar.
                            retryAfter = Date().addingTimeInterval(10)
                            await MainActor.run {
                                model.markSystemTranslationUnavailable()
                            }
                        }
                    }
                    try? await Task.sleep(nanoseconds: 350_000_000)
                }
            }
        } else {
            content
        }
        #else
        content
        #endif
    }
}
