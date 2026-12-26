// Test fixture reads a synthetic PNG on stdin only. It never captures a screen.
import Foundation
@main
struct CheckRecognition {
    static func main() {
        let data=FileHandle.standardInput.readDataToEndOfFile()
        print(Recognition.analyze(data))
    }
}
