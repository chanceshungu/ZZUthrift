"""Seed demo data so the app isn't empty on first run.

    python -m app.seed        (from backend/)

Creates three demo Coug accounts and a handful of listings. Log in as any
of them with the one-time code shown on the development sign-in page.
"""

import os
from datetime import timedelta

from .database import Base, SessionLocal, engine
from .demo_images import write_demo_images
from .models import (
    Category,
    Conversation,
    Listing,
    ListingImage,
    ListingType,
    Message,
    Rating,
    User,
    WantedPost,
    utcnow,
)


def run():
    if os.getenv("ENVIRONMENT", "development").lower() == "production":
        raise SystemExit("Refusing to add demo accounts to production")
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    if db.query(User).first():
        print("Database already has data. Skipping seed.")
        return

    avery = User(
        email="avery.chen@wsu.edu",
        name="Avery Chen",
        bio="Junior, comms major. Selling out my closet before study abroad. Meet at the CUB.",
        major="Strategic Communication",
        school_year="Junior",
    )
    jordan = User(
        email="jordan.reyes@wsu.edu",
        name="Jordan Reyes",
        bio="MechE senior. Textbooks, tools, and a very loved futon.",
        major="Mechanical Engineering",
        school_year="Senior",
    )
    sam = User(
        email="sam.okafor@wsu.edu",
        name="Sam Okafor",
        bio="Grad student in CS. Tech I've outgrown, priced to move.",
        major="Computer Science",
        school_year="Graduate student",
    )
    db.add_all([avery, jordan, sam])
    db.flush()

    listings = [
        Listing(
            owner_id=avery.id,
            title="WSU crimson hoodie (M)",
            category=Category.clothes,
            listing_type=ListingType.sell,
            price=18,
            pickup_area="CUB",
            description="Classic crimson Cougars hoodie, size M. Worn one season, no stains. Perfect for game days at Martin Stadium.",
        ),
        Listing(
            owner_id=avery.id,
            title="Winter parka for Pullman weather",
            category=Category.clothes,
            listing_type=ListingType.sell,
            price=45,
            pickup_area="Northside residence halls",
            description="Survived two Palouse winters, will survive more. Women's S, dark gray, hood with faux fur trim.",
        ),
        Listing(
            owner_id=jordan.id,
            title="Calc 3 textbook (Stewart, 9th ed.)",
            category=Category.textbooks,
            listing_type=ListingType.sell,
            price=35,
            pickup_area="Terrell Library",
            description="Stewart Multivariable Calculus for MATH 273. Light highlighting in chapters 12 to 14. Half the Bookie price.",
        ),
        Listing(
            owner_id=jordan.id,
            title="Free futon for a good dorm",
            category=Category.furniture,
            listing_type=ListingType.free,
            price=0,
            pickup_area="Southside residence halls",
            description="Black metal-frame futon. A little creaky, extremely nap-worthy. You haul from Stephenson East, ground floor.",
        ),
        Listing(
            owner_id=jordan.id,
            title="TI-84 Plus CE, trade for tools",
            category=Category.tech,
            listing_type=ListingType.trade,
            price=0,
            pickup_area="CUB",
            description="Works perfectly, comes with charger. Looking to trade for a socket set or decent multimeter.",
        ),
        Listing(
            owner_id=sam.id,
            title='27" 1440p monitor (Dell)',
            category=Category.tech,
            listing_type=ListingType.sell,
            price=110,
            pickup_area="Chinook Student Center",
            description="Dell S2721DS, 75Hz, great for coding and Netflix. Includes HDMI cable. Pickup near Chinook.",
        ),
        Listing(
            owner_id=sam.id,
            title="Mini fridge, dorm-sized",
            category=Category.dorm,
            listing_type=ListingType.sell,
            price=40,
            pickup_area="Northside residence halls",
            description="3.2 cu ft, cold and quiet. Cleaned and defrosted. Fits under a lofted bed.",
        ),
        Listing(
            owner_id=sam.id,
            title="CS 121/223 course books bundle",
            category=Category.textbooks,
            listing_type=ListingType.free,
            price=0,
            pickup_area="Terrell Library",
            description="Intro programming + data structures references. Free to any Coug starting the CS sequence.",
        ),
    ]
    db.add_all(listings)
    db.flush()
    for listing in listings:
        listing.expires_at = utcnow() + timedelta(days=120)

    # Realistic, locally bundled demo photography so first boot feels trustworthy.
    art = write_demo_images()
    photo_for = [
        "demo-hoodie-photo.webp",
        "demo-parka-photo.webp",
        "demo-calc-photo.webp",
        "demo-futon-photo.webp",
        "demo-ti84-photo.webp",
        "demo-monitor-photo.webp",
        "demo-fridge-photo.webp",
        "demo-books-photo.webp",
    ]
    for listing, fname in zip(listings, photo_for, strict=True):
        db.add(ListingImage(listing_id=listing.id, url=art[fname], position=0))

    db.add(
        WantedPost(
            user_id=sam.id,
            title="Looking for a laptop or MacBook",
            description="CS major, mine died mid-semester. Anything that runs VS Code. Budget ~$400.",
            category=Category.tech,
        )
    )

    convo = Conversation(listing_id=listings[2].id, buyer_id=avery.id, seller_id=jordan.id)
    db.add(convo)
    db.flush()
    db.add_all(
        [
            Message(
                conversation_id=convo.id,
                sender_id=avery.id,
                body="Hey! Is the Calc 3 book still available? Could meet at the CUB tomorrow.",
            ),
            Message(
                conversation_id=convo.id,
                sender_id=jordan.id,
                body="Yep, still got it. CUB at noon works. I'll be by the Starbucks.",
            ),
        ]
    )
    db.add(
        Rating(
            ratee_id=jordan.id,
            rater_id=avery.id,
            listing_id=listings[2].id,
            stars=5,
            comment="Quick reply, fair price, book exactly as described. Go Cougs!",
        )
    )
    db.commit()
    print("Seeded 3 users, 8 listings, 1 conversation. Try logging in as avery.chen@wsu.edu")


if __name__ == "__main__":
    run()
