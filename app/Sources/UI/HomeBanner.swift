import SwiftUI

/// The banner at the head of the Figmod page's card, joined to it, with the project's
/// wordmark at the left and its line at the right. Still. White in a dark window; in a light
/// one white was lost on the window, so there it is the card's own fill, a little darker.
///
/// What the owner settled on after three that moved, each stashed at his word (`git stash
/// list`): the mark written out and selected on Figma's dotted canvas, a longer play with
/// Figma's pointer, and a mesh of colour with a dial of Figmod's features after a clip of
/// Calendly's.
struct HomeBanner: View {
    /// What has the page end a margin short of the window's foot in a window of the default
    /// size (680 points), with the page's other cards as they are: the owner's aim for it.
    private static let height: CGFloat = 187
    private static let margin: CGFloat = 28

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        HStack {
            Wordmark()
            Spacer(minLength: 12)
            Text("Make Figma yours.")
                .font(.system(size: 17))
                .foregroundStyle(.black.opacity(0.5))
                .lineLimit(1)
        }
        .padding(.horizontal, Self.margin)
        .frame(maxWidth: .infinity)
        .frame(height: Self.height)
        .background(colorScheme == .dark ? .white : .black.opacity(0.03))
        .accessibilityElement()
        .accessibilityAddTraits(.isImage)
        .accessibilityLabel("Figmod: Make Figma yours.")
    }
}

/// The project's wordmark, its mark and its name, as assets/figmod-wordmark.svg has them,
/// in black.
private struct Wordmark: View {
    /// A unit of the wordmark, which is 22.3336 by 5 of them, in points.
    private static let unit: CGFloat = 6.5
    private static let size = CGSize(width: 22.3336, height: 5)
    /// Where its mark's box of 274 begins, how large one of those is in it, and the line it
    /// is drawn with; and how far its letters are set over.
    private static let markAt = CGPoint(x: 0.04821, y: 0.29821)
    private static let markUnit: CGFloat = 0.016071
    /// The wordmark's own is 24: the owner asked for the mark heavier here.
    private static let markStroke: CGFloat = 29
    private static let lettersShift: CGFloat = 0.25

    private static let lines = [
        "M62.4783 9C73.2702 10.072 83.7728 14.739 92.0398 23.0059L171.668 102.635C172.843 103.81 173.946 105.031 174.976 106.291H57.5475C45.8451 106.291 35.1085 102.158 26.7159 95.2732L23.2442 91.8015C9.12789 77.6851 5.50333 57.0523 12.366 39.587C19.5366 21.6628 37.0629 9.00022 57.5475 9H62.4783Z",
        "M216.353 9C243.219 9 264.998 30.7796 264.999 57.6456C264.999 84.5119 243.219 106.291 216.353 106.291H174.983C173.953 105.031 172.85 103.81 171.675 102.635L92.0469 23.0059C83.7821 14.7414 73.283 10.0746 62.4941 9.00109L216.353 9Z",
        "M174.979 106.279C190.596 125.386 189.494 153.595 171.673 171.417C152.675 190.414 121.874 190.414 102.877 171.417L26.7197 95.261C35.1123 102.146 45.8501 106.279 57.5524 106.279H174.979Z",
        "M57.9152 264.997C31.0489 264.997 9.26953 243.202 9.26953 216.318V197.466C9.26953 170.581 31.0489 148.787 57.9152 148.787C84.7814 148.787 106.561 170.581 106.561 197.466V216.318C106.561 243.202 84.7814 264.997 57.9152 264.997Z"
    ].map(Path.init(svg:))

    private static let letters = Path(svg: "M5.87 3.767V0.393H8.032V0.997H6.528V1.806H7.782V2.41H6.528V3.767ZM8.485 3.767V1.357H9.122V3.767ZM8.805 0.968Q8.659 0.968 8.549 0.858Q8.439 0.748 8.439 0.601Q8.439 0.45 8.549 0.342Q8.659 0.235 8.805 0.235Q8.957 0.235 9.064 0.342Q9.172 0.45 9.172 0.601Q9.172 0.748 9.064 0.858Q8.957 0.968 8.805 0.968ZM10.794 4.795Q10.519 4.795 10.309 4.755Q10.098 4.716 9.953 4.654Q9.807 4.593 9.718 4.529L9.966 4.019Q10.035 4.055 10.145 4.106Q10.254 4.157 10.409 4.194Q10.565 4.232 10.768 4.232Q10.958 4.232 11.106 4.157Q11.255 4.081 11.339 3.925Q11.424 3.769 11.424 3.528V3.295Q11.303 3.484 11.11 3.591Q10.917 3.698 10.671 3.698Q10.338 3.698 10.094 3.555Q9.849 3.411 9.715 3.15Q9.581 2.888 9.581 2.535Q9.581 2.156 9.715 1.88Q9.849 1.604 10.094 1.452Q10.338 1.299 10.671 1.299Q10.917 1.299 11.11 1.412Q11.303 1.524 11.424 1.733V1.357H12.06V3.505Q12.06 3.913 11.906 4.203Q11.752 4.493 11.468 4.644Q11.184 4.795 10.794 4.795ZM10.853 3.165Q11.018 3.165 11.14 3.08Q11.262 2.996 11.33 2.849Q11.398 2.703 11.398 2.515Q11.398 2.323 11.328 2.177Q11.259 2.032 11.137 1.95Q11.015 1.868 10.848 1.868Q10.678 1.868 10.549 1.95Q10.42 2.032 10.348 2.177Q10.275 2.323 10.273 2.515Q10.275 2.703 10.349 2.849Q10.422 2.996 10.553 3.08Q10.683 3.165 10.853 3.165ZM12.608 3.767V1.357H13.208L13.234 1.672Q13.348 1.489 13.519 1.394Q13.691 1.299 13.907 1.299Q14.2 1.299 14.398 1.425Q14.597 1.551 14.689 1.812Q14.798 1.562 14.991 1.431Q15.183 1.299 15.437 1.299Q15.861 1.299 16.083 1.566Q16.306 1.833 16.304 2.389V3.767H15.668V2.533Q15.668 2.289 15.615 2.153Q15.563 2.016 15.471 1.958Q15.379 1.899 15.253 1.896Q15.021 1.89 14.898 2.046Q14.774 2.203 14.774 2.502V3.767H14.138V2.533Q14.138 2.289 14.086 2.153Q14.033 2.016 13.941 1.958Q13.849 1.899 13.723 1.896Q13.491 1.89 13.368 2.046Q13.245 2.203 13.245 2.502V3.767ZM17.945 3.825Q17.575 3.825 17.29 3.663Q17.005 3.502 16.843 3.218Q16.681 2.933 16.681 2.562Q16.681 2.191 16.84 1.907Q17 1.622 17.285 1.461Q17.57 1.299 17.935 1.299Q18.305 1.299 18.59 1.461Q18.875 1.622 19.035 1.907Q19.194 2.191 19.194 2.562Q19.194 2.933 19.035 3.218Q18.876 3.502 18.593 3.663Q18.31 3.825 17.945 3.825ZM17.945 3.239Q18.122 3.239 18.256 3.152Q18.39 3.066 18.467 2.914Q18.544 2.761 18.544 2.562Q18.544 2.363 18.466 2.211Q18.389 2.059 18.251 1.972Q18.114 1.885 17.936 1.885Q17.759 1.885 17.623 1.972Q17.486 2.058 17.409 2.21Q17.332 2.362 17.332 2.561Q17.332 2.761 17.41 2.912Q17.488 3.064 17.627 3.152Q17.766 3.239 17.945 3.239ZM20.571 3.825Q20.238 3.825 19.994 3.671Q19.75 3.516 19.616 3.231Q19.482 2.946 19.482 2.562Q19.482 2.174 19.616 1.891Q19.75 1.608 19.994 1.453Q20.238 1.299 20.571 1.299Q20.808 1.299 20.993 1.399Q21.177 1.498 21.295 1.68V0.393H21.931V3.767H21.327L21.306 3.43Q21.189 3.618 21.001 3.721Q20.814 3.825 20.571 3.825ZM20.733 3.241Q20.892 3.241 21.015 3.161Q21.139 3.081 21.212 2.937Q21.286 2.792 21.295 2.61V2.516Q21.286 2.332 21.212 2.189Q21.139 2.046 21.014 1.966Q20.889 1.886 20.728 1.886Q20.558 1.886 20.425 1.972Q20.291 2.058 20.216 2.211Q20.141 2.363 20.141 2.562Q20.141 2.761 20.219 2.913Q20.296 3.066 20.43 3.153Q20.563 3.241 20.733 3.241Z")

    var body: some View {
        let mark = CGAffineTransform(translationX: Self.markAt.x * Self.unit, y: Self.markAt.y * Self.unit)
            .scaledBy(x: Self.markUnit * Self.unit, y: Self.markUnit * Self.unit)
        ZStack(alignment: .topLeading) {
            ForEach(Self.lines.indices, id: \.self) { index in
                Self.lines[index].applying(mark)
                    .stroke(.black, lineWidth: Self.markStroke * Self.markUnit * Self.unit)
            }
            Self.letters
                .applying(CGAffineTransform(translationX: Self.lettersShift * Self.unit, y: 0).scaledBy(x: Self.unit, y: Self.unit))
                .fill(.black)
        }
        .frame(width: Self.size.width * Self.unit, height: Self.size.height * Self.unit)
    }
}

private extension Path {
    /// A path from an SVG path's data, of the commands the mark and the wordmark have: M, L,
    /// H, V, C, Q and Z, each with coordinates that are not relative.
    init(svg data: String) {
        var path = Path(), at = CGPoint.zero
        let scanner = Scanner(string: data)
        scanner.charactersToBeSkipped = CharacterSet(charactersIn: ", \n")
        var command: Character = "M"
        func number() -> CGFloat { CGFloat(scanner.scanDouble() ?? 0) }
        scan: while !scanner.isAtEnd {
            // A letter at a time: one command can follow another with nothing between ("ZM").
            if let next = scanner.string[scanner.currentIndex...].first(where: { !", \n".contains($0) }), next.isLetter {
                _ = scanner.scanUpToCharacters(from: .letters)
                command = scanner.scanCharacter() ?? command
            }
            switch command {
            case "M":
                at = CGPoint(x: number(), y: number())
                path.move(to: at)
                command = "L"
            case "L":
                at = CGPoint(x: number(), y: number())
                path.addLine(to: at)
            case "H":
                at.x = number()
                path.addLine(to: at)
            case "V":
                at.y = number()
                path.addLine(to: at)
            case "C":
                let first = CGPoint(x: number(), y: number()), second = CGPoint(x: number(), y: number())
                at = CGPoint(x: number(), y: number())
                path.addCurve(to: at, control1: first, control2: second)
            case "Q":
                let control = CGPoint(x: number(), y: number())
                at = CGPoint(x: number(), y: number())
                path.addQuadCurve(to: at, control: control)
            case "Z":
                path.closeSubpath()
            default:
                break scan
            }
        }
        self = path
    }
}
