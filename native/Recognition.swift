import AppKit
import Vision

// All analysis runs locally on the one captured still. Local OCR guesses help preview replacements.
// Only deliberate edits can become delivery instructions.
enum Recognition {
    struct Line: Codable {
        var rect:[Double]
        var words:[[Double]]
        var guesses:[String]
        var guess:String
    }
    struct Result: Codable {
        var lines=[Line]()
        var map:String?
        var width=0
        var height=0
    }
    static func rect(_ b:CGRect)->[Double] {
        [b.minX,1-b.maxY,b.width,b.height].map{Double($0)}
    }
    // Expose white lettering on near-white paper to a second OCR pass. This
    // grayscale copy never becomes an editable layer or a handoff image.
    static func highlights(_ image:CGImage)->CGImage? {
        let factor=min(1,2048.0/Double(max(image.width,image.height)))
        let w=max(1,Int(Double(image.width)*factor)),h=max(1,Int(Double(image.height)*factor))
        guard let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:w,
            space:CGColorSpaceCreateDeviceGray(),bitmapInfo:CGImageAlphaInfo.none.rawValue),
            let data=ctx.data?.assumingMemoryBound(to:UInt8.self) else{return nil}
        ctx.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
        var white=0,paper=0
        for i in 0..<(w*h){
            let v=Int(data[i])
            if v>=254{white+=1}else if v>=232{paper+=1}
            data[i]=UInt8(min(255,(255-v)*28))
        }
        guard white>=80,paper>=max(150,w*h/500) else{return nil}
        return ctx.makeImage()
    }
    static func analyze(_ data:Data)->String {
        guard let src=CGImageSourceCreateWithData(data as CFData,nil),
              let image=CGImageSourceCreateImageAtIndex(src,0,nil) else{return "{}"}
        let handler=VNImageRequestHandler(cgImage:image)
        var result=Result()
        func recognize(_ request:VNImageRequestHandler,extra:Bool){
            let read=VNRecognizeTextRequest()
            read.recognitionLevel = .accurate
            read.automaticallyDetectsLanguage=true
            read.usesLanguageCorrection=false
            read.minimumTextHeight=0.004
            guard (try? request.perform([read])) != nil else{return}
            for observation in (read.results ?? []).prefix(360-result.lines.count){
                guard let c=observation.topCandidates(1).first else{continue}
                if extra{
                    let b=rect(observation.boundingBox)
                    guard c.confidence>=0.65,c.string.count>=2,
                          !result.lines.contains(where:{ line in
                              let a=line.rect
                              let w=min(a[0]+a[2],b[0]+b[2])-max(a[0],b[0])
                              let h=min(a[1]+a[3],b[1]+b[3])-max(a[1],b[1])
                              return w>0 && h>0 && w*h>0.45*min(a[2]*a[3],b[2]*b[3])
                          }) else{continue}
                }
                let parts=c.string.split(whereSeparator:{$0.isWhitespace})
                let boxes=parts.count>1 ? parts.prefix(64).compactMap { part -> [Double]? in
                    guard let region=try? c.boundingBox(for:part.startIndex..<part.endIndex) else{return nil}
                    return rect(region.boundingBox)
                }:[]
                let guesses=parts.prefix(64).map{String($0.prefix(100))}
                result.lines.append(Line(rect:rect(observation.boundingBox),words:boxes,
                    guesses:boxes.count==guesses.count ? guesses:[],guess:String(c.string.prefix(160))))
            }
        }
        recognize(handler,extra:false)
        if result.lines.count<360,let light=highlights(image){
            recognize(VNImageRequestHandler(cgImage:light),extra:true)
        }
        let fg=VNGenerateForegroundInstanceMaskRequest()
        if (try? handler.perform([fg])) != nil,let ob=fg.results?.first {
            let map=ob.instanceMask
            let w=CVPixelBufferGetWidth(map),h=CVPixelBufferGetHeight(map)
            if CVPixelBufferGetPixelFormatType(map)==kCVPixelFormatType_OneComponent8,w*h<=1048576,
               CVPixelBufferLockBaseAddress(map,.readOnly)==kCVReturnSuccess {
                defer{CVPixelBufferUnlockBaseAddress(map,.readOnly)}
                if let base=CVPixelBufferGetBaseAddress(map) {
                    var bytes=Data(capacity:w*h)
                    for y in 0..<h{
                        bytes.append(base.advanced(by:y*CVPixelBufferGetBytesPerRow(map)).assumingMemoryBound(to:UInt8.self),count:w)
                    }
                    result.map=bytes.base64EncodedString();result.width=w;result.height=h
                }
            }
        }
        guard let json=try? JSONEncoder().encode(result) else{return "{}"}
        return String(decoding:json,as:UTF8.self)
    }
}
