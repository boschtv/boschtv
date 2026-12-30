// Port of GuideImagesTest.kt.
import { describe, expect, it } from 'vitest'
import { GuideImages } from './GuideImage'

const poster = 'https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p18753686_b_v12_aa.jpg?supportsTransparency=false'

describe('GuideImagesTest', () => {
  it('ziggoPostersHaveAWideVersion', () => {
    expect(GuideImages.wide(poster, 640)).toEqual(['h8', 'h10'].map((it) => `https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p18753686_b_${it}_aa.jpg?w=640`))
    expect(GuideImages.sized(poster, 400)).toBe('https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p18753686_b_v12_aa.jpg?w=400')
  })

  it('otherPicturesStayAsTheyAre', () => {
    const other = 'https://tvgidsassets.nl/v3/images/abc.jpg'
    expect(GuideImages.wide(other, 640)).toEqual([])
    expect(GuideImages.sized(other, 640)).toBe(other)
  })

  it('aWideVersionThatIsNotThereIsNotAskedForAgain', () => {
    const [first, second] = GuideImages.wide(poster, 640)
    expect(GuideImages.choices(poster, true, 640)).toEqual([first, second, GuideImages.sized(poster, 640)])
    GuideImages.noSuch(first!)
    expect(GuideImages.choices(poster, true, 640)).toEqual([second, GuideImages.sized(poster, 640)])
    GuideImages.noSuch(second!)
    expect(GuideImages.choices(poster, true, 640)).toEqual([GuideImages.sized(poster, 640)])
    expect(GuideImages.choices(poster, false, 480)).toEqual([GuideImages.sized(poster, 480)])
  })

  it('nothing in, nothing out', () => {
    expect(GuideImages.wide(null, 640)).toEqual([])
    expect(GuideImages.sized(undefined, 640)).toBe(null)
  })
})
