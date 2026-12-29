export async function seedSample(models){
  const {Sport,Service,Venue,Equipment}=models;
  const sports=[
    {name:'Cricket',slug:'cricket',description:'Book a cricket practice or match court.'},
    {name:'Futsal',slug:'futsal',description:'Book a small-sided football ground.'},
    {name:'Badminton',slug:'badminton',description:'Book an indoor badminton court.'},
  ];
  const sportIds={};
  for(const sport of sports){
    const row=await Sport.findOneAndUpdate({slug:sport.slug},{$setOnInsert:sport},{upsert:true,new:true,setDefaultsOnInsert:true});
    sportIds[sport.slug]=row._id;
  }
  for(const service of [{name:'Equipment rental',slug:'equipment-rental',description:'Rent available sports equipment.'},
    {name:'Court booking',slug:'court-booking',description:'Reserve a playable court or ground.'},
    {name:'Coaching',slug:'coaching',description:'Contact the venue to ask about coaching.'}]){
    await Service.updateOne({slug:service.slug},{$setOnInsert:service},{upsert:true,setDefaultsOnInsert:true});
  }
  const hours=Object.fromEntries(['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].map(d=>[d,{openMin:600,closeMin:1560,closed:false}]));
  const data=[
    {name:'Sample Cricket Court',slug:'sample-cricket-court',sport:'cricket',rate:2500,capacity:16,area:'Example North',item:'Cricket bat',price:150,stock:8},
    {name:'Sample Futsal Ground',slug:'sample-futsal-ground',sport:'futsal',rate:3500,capacity:12,area:'Example Central',item:'Football',price:100,stock:5},
    {name:'Sample Badminton Court',slug:'sample-badminton-court',sport:'badminton',rate:1500,capacity:4,area:'Example South',item:'Racket',price:100,stock:6},
  ];
  for(const v of data){
    const row=await Venue.findOneAndUpdate({slug:v.slug},{$setOnInsert:{name:v.name,slug:v.slug,description:'Sample development venue.',
      area:v.area,address:'Sample address, configure a real venue before launch',capacity:v.capacity,
      sports:[{sportId:sportIds[v.sport],hourlyRate:v.rate}],weeklyHours:hours,amenities:[]}},
      {upsert:true,new:true,setDefaultsOnInsert:true});
    // Never add items to an existing catalog entry that no longer offers this sport.
    if(row.sports.some(r=>String(r.sportId)===String(sportIds[v.sport]))){
      const key={venueId:row._id,sportId:sportIds[v.sport],name:v.item};
      await Equipment.updateOne(key,{$setOnInsert:{...key,rentPrice:v.price,stock:v.stock}},{upsert:true,setDefaultsOnInsert:true});
    }
  }
}
