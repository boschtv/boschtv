package nl.boschtv.tv

import nl.boschtv.tv.ui.GuideImages
import org.junit.Assert.assertEquals
import org.junit.Test

class GuideImagesTest {
    private val poster = "https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p18753686_b_v12_aa.jpg?supportsTransparency=false"

    @Test fun ziggoPostersHaveAWideVersion() {
        assertEquals("https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p18753686_b_h8_aa.jpg?w=640", GuideImages.wide(poster, 640))
        assertEquals("https://staticqbr-prod-nl.gnp.cloud.ziggogo.tv/image-service/ImagesEPG/EventImages/p18753686_b_v12_aa.jpg?w=400", GuideImages.sized(poster, 400))
    }

    @Test fun otherPicturesStayAsTheyAre() {
        val other = "https://tvgidsassets.nl/v3/images/abc.jpg"
        assertEquals(null, GuideImages.wide(other, 640))
        assertEquals(other, GuideImages.sized(other, 640))
    }

    @Test fun aWideVersionThatIsNotThereIsNotAskedForAgain() {
        val wide = GuideImages.wide(poster, 640)!!
        assertEquals(listOf(wide, GuideImages.sized(poster, 640)), GuideImages.choices(poster, wide = true, width = 640))
        GuideImages.noSuch(wide)
        assertEquals(listOf(GuideImages.sized(poster, 640)), GuideImages.choices(poster, wide = true, width = 640))
        assertEquals(listOf(GuideImages.sized(poster, 480)), GuideImages.choices(poster, wide = false, width = 480))
    }
}
